"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { readEvents } from "@/harness/agent/events";
import { AGENT_LIMITS, CUT_NOTE, FAILED_MESSAGE, MESSAGE_MAX_CHARS, type AgentEvent, type AgentMessage, type AgentTurnRequest, type ApprovalGrant, type ProposedAction, type StandingPolicy, type ToolRecord } from "@/harness/agent/types";
import type { KeptLine } from "@/harness/policy/types";
import { DEFAULT_POLICY } from "@/harness/policy/types";
import { localNowText } from "@/lib/local-time";
import { idbKeyValue, type KeyValue } from "@/lib/profiles/kv";
import type { MemoryStore } from "@/lib/memory/store";
import { fetchWithSession } from "@/lib/session-client";
import type { EpisodeLine } from "@/harness/memory/episodes";
import { runClientTool, type ClientResult } from "./client-tools";
import { agentSessionKey } from "./session-key";

export type AgentStatus = "idle" | "running" | "waiting_approval" | "offline" | "error";

export interface AgentSessionDeps {
  fetchImpl: typeof fetch;
  /** The profile's memory. Pass the store the app already has open, so both see the same notes. */
  memory: () => Promise<MemoryStore>;
  ability: () => Promise<AgentTurnRequest["ability"]>;
  /** Where the conversation is kept between visits. */
  kv: KeyValue;
  online: () => boolean;
  policy?: StandingPolicy;
  /** The situation pack picked, by id. A function is read at each turn, so a pick made mid-conversation counts. */
  pack?: string | (() => string | undefined);
  privateMode?: boolean;
  /** Read each time the conversation would be read from or written to this device. False (for example, off the record): nothing is kept. */
  shouldPersist?: () => boolean;
  /** Called after the browser ran a tool for the agent (notes.search, notes.propose, phrase.save). */
  onClientTool?: (tool: string, result: ClientResult) => void;
  /**
   * Called when the conversation is cleared, with what the person typed in it (never a document's
   * text), unless it was private. The app uses it to suggest an episode note when Suggest notes is on.
   */
  onEnd?: (lines: EpisodeLine[]) => void;
  /** How long OnBeat may work on one request before it gives up (45 s). */
  timeoutMs?: number;
  /** Words the person saved themselves (their emergency card's message), sent so lines built from them count as theirs. */
  ownWords?: () => Promise<string[]>;
}

/** What the person sees when OnBeat works too long on one request. */
export const TOO_LONG_MESSAGE = "This is taking too long. Try again, or type fewer words.";
export const AGENT_TIMEOUT_MS = 45_000;

export interface SendOptions {
  untrusted?: boolean;
  /** What the person is asking for, sent first as their own words, before the untrusted text. */
  instruction?: string;
  source?: "document" | "partner";
  context?: { text: string; source: "document" | "partner" }[];
}

export interface AgentSessionApi {
  events: AgentEvent[];
  /**
   * `untrusted`: the text is a document or another person's line, shown to the model as data; `source` says which.
   * `context`: lines sent first as untrusted data (for example the conversation so far), in the same turn.
   * `instruction`: what the person is asking for, sent as their own message before the untrusted text.
   */
  send(text: string, opts?: SendOptions): void;
  /** `kept`: for a card with lines, the lines the person kept, in order, as they left them. */
  approve(a: ProposedAction, token: string, kept?: KeptLine[]): void;
  deny(actionId: string): void;
  stop(): void;
  /** Forgets the conversation: what is kept on this device and any pending approvals. */
  clear(): void;
  status: AgentStatus;
}

const sessionKey = agentSessionKey;
/** Leaves room under the server's 64 KB for headers and JSON escaping. */
const BODY_BUDGET = AGENT_LIMITS.bodyBytes - 4 * 1024;
const KEEP_EVENTS = 300;

interface Stored {
  v: 1;
  sessionId: string;
  messages: AgentMessage[];
  events: AgentEvent[];
}

/** Error text for an answer the route refused. */
function refusal(status: number): string {
  if (status === 503) return "The helper is switched off right now. Talk and your phrases still work.";
  if (status === 429) return "That was a lot of requests. Try again in a minute.";
  return FAILED_MESSAGE;
}

/**
 * One conversation with the agent for one profile. The server keeps nothing between turns, so this
 * holds the transcript, sends it each turn, runs the tools the server hands to the browser, and
 * carries the person's approvals back. Not React-specific; useAgentSession wraps it.
 */
export class AgentSession {
  private messages: AgentMessage[] = [];
  private events: AgentEvent[] = [];
  private status: AgentStatus = "idle";
  private snapshot: { events: AgentEvent[]; status: AgentStatus } = { events: [], status: "idle" };
  private sessionId: string = crypto.randomUUID();
  private grants: ApprovalGrant[] = [];
  private results: ClientResult[] = [];
  /** Actions shown to the person and not yet answered. */
  private pending = new Map<string, ProposedAction>();
  private controller: AbortController | null = null;
  /** Model steps used on the current request, across its automatic follow-up turns. */
  private steps = 0;
  /** Bumped by stop(): anything still arriving from an older turn is ignored. */
  private generation = 0;
  private listeners = new Set<() => void>();
  private loaded: Promise<void> | null = null;
  /** Something was said while nothing may be kept: the conversation stays off this device until it is cleared. */
  private unkept = false;
  /** Gives up on a request that runs too long. */
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The messages the last send added, while nothing has come back for them: a Stop or time-out takes them back, so sending again doesn't repeat them. */
  private unanswered: number | null = null;

  constructor(
    private readonly profileId: string,
    private readonly deps: AgentSessionDeps,
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  /** Loads the kept conversation. Safe to call more than once. */
  start(): Promise<void> {
    // Run inside a promise: a browser with no storage throws at once, and that must not break the page.
    this.loaded ??= Promise.resolve()
      .then(() => (this.keeping() ? this.deps.kv.get<Stored>(sessionKey(this.profileId)) : undefined))
      .then((stored) => {
        if (stored?.v !== 1) return;
        this.sessionId = stored.sessionId;
        this.messages = [...stored.messages, ...this.messages];
        this.events = [...stored.events, ...this.events];
        this.emit();
      })
      .catch(() => {});
    return this.loaded;
  }

  private keeping(): boolean {
    try {
      return this.deps.shouldPersist?.() ?? true;
    } catch {
      return false;
    }
  }

  /** Stops listening to a turn in flight without dropping anything kept. */
  dispose(): void {
    this.generation++;
    this.controller?.abort();
    this.controller = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  send = (text: string, opts: SendOptions = {}): void => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const instruction = opts.instruction?.trim();
    if (instruction) this.messages.push({ role: "user", content: instruction });
    // The server takes 16,000 characters a message. A document says it was cut; typing just stops there.
    const cut = (t: string, untrusted: boolean) => (t.length > MESSAGE_MAX_CHARS ? (untrusted ? `${t.slice(0, MESSAGE_MAX_CHARS)}\n${CUT_NOTE}` : t.slice(0, MESSAGE_MAX_CHARS)) : t);
    const context = (opts.context ?? []).flatMap((c) =>
      c.text.trim() ? [{ role: "user" as const, content: cut(c.text.trim(), true), untrusted: true as const, source: c.source }] : [],
    );
    this.messages.push(...context);
    const content = cut(trimmed, !!opts.untrusted);
    this.messages.push(opts.untrusted ? { role: "user", content, untrusted: true, source: opts.source ?? "document" } : { role: "user", content });
    this.steps = 0;
    if (!this.keeping()) this.unkept = true;
    // Kept in order with what comes back, so the conversation reads the same after a reload.
    this.push({ t: "user", text: content, ...(opts.untrusted ? { untrusted: true } : {}), ...(context.length ? { withContext: true } : {}) });
    this.unanswered = (instruction ? 1 : 0) + context.length + 1;
    void this.turn();
  };

  approve = (a: ProposedAction, token: string, kept?: KeptLine[]): void => {
    if (!this.pending.delete(a.id)) return;
    this.grants.push({ actionId: a.id, token, ...(kept ? { kept } : {}) });
    if (!this.pending.size) void this.turn();
  };

  deny = (actionId: string): void => {
    if (!this.pending.delete(actionId)) return;
    if (!this.pending.size) void this.turn();
  };

  clear = (): void => {
    if (!this.deps.privateMode && this.deps.onEnd) {
      const lines: EpisodeLine[] = this.messages.filter((m) => m.role === "user" && !m.untrusted).map((m) => ({ speaker: "user", text: m.content }));
      if (lines.length) this.deps.onEnd(lines);
    }
    this.dispose();
    this.pending.clear();
    this.grants = [];
    this.results = [];
    this.messages = [];
    this.events = [];
    this.unanswered = null;
    this.steps = 0;
    this.sessionId = crypto.randomUUID();
    this.unkept = false;
    this.setStatus("idle");
    void Promise.resolve()
      .then(() => this.deps.kv.del(sessionKey(this.profileId)))
      .catch(() => {});
  };

  stop = (): void => {
    this.dispose();
    this.dropUnanswered();
    this.pending.clear();
    this.grants = [];
    this.results = [];
    this.setStatus("idle");
    void this.persist();
  };

  private emit(): void {
    this.snapshot = { events: this.events, status: this.status };
    for (const l of this.listeners) l();
  }

  private setStatus(status: AgentStatus): void {
    this.status = status;
    if (status !== "running" && this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    } else if (status === "running" && !this.timer) {
      this.timer = setTimeout(() => this.tooLong(), this.deps.timeoutMs ?? AGENT_TIMEOUT_MS);
    }
    this.emit();
  }

  /** Nothing came of the request in time: it is dropped, and the person is told in plain words. */
  private tooLong(): void {
    this.timer = null;
    if (this.status !== "running") return;
    this.dispose();
    this.dropUnanswered();
    this.pending.clear();
    this.grants = [];
    this.results = [];
    this.push({ t: "stop", reason: "error", message: TOO_LONG_MESSAGE });
    this.setStatus("error");
    void this.persist();
  }

  /** Takes back a message nothing came back for (the screen gives its words back to the person). */
  private dropUnanswered(): void {
    const n = this.unanswered;
    this.unanswered = null;
    if (!n || this.events.at(-1)?.t !== "user") return;
    this.messages = this.messages.slice(0, -n);
    this.events = this.events.slice(0, -1);
    this.emit();
  }

  private push(e: AgentEvent): void {
    if (e.t !== "user") this.unanswered = null;
    // A reply that arrives while nothing may be kept keeps the whole conversation off this device.
    if (!this.keeping()) this.unkept = true;
    this.events = [...this.events, e];
    this.apply(e);
    this.emit();
  }

  /** Keeps the transcript the server will be sent next turn. */
  private apply(e: AgentEvent): void {
    const last = this.messages.at(-1);
    if (e.t === "text") {
      if (last?.role === "assistant") last.content += e.delta;
      else this.messages.push({ role: "assistant", content: e.delta });
    } else if (e.t === "client_tool") {
      // After a card with lines, the browser runs the lines the person kept: the record says so.
      this.recordCall(e.id, { tool: e.tool, args: e.args }, true);
    } else if (e.t === "tool_call") {
      this.recordCall(e.id, { tool: e.tool, args: e.args });
    } else if (e.t === "needs_approval") {
      this.recordCall(e.action.id, { tool: e.action.tool, args: e.action.args });
    } else if (e.t === "tool_result") {
      const m = this.messages.find((x) => x.role === "tool" && x.toolCallId === e.id);
      if (!m) return;
      const record = JSON.parse(m.content) as ToolRecord;
      const full = JSON.stringify(e.ok ? { tool: record.tool, args: record.args, ok: true, result: e.result } : { tool: record.tool, args: record.args, ok: false, error: e.error });
      // A result too long to send again is kept as a note that it was cut.
      m.content = full.length <= MESSAGE_MAX_CHARS ? full : JSON.stringify({ tool: record.tool, args: record.args, ok: e.ok, result: CUT_NOTE });
    }
  }

  private recordCall(id: string, record: ToolRecord, replace = false): void {
    const existing = this.messages.find((m) => m.role === "tool" && m.toolCallId === id);
    if (existing && replace) existing.content = JSON.stringify(record);
    if (existing) return;
    this.messages.push({ role: "tool", toolCallId: id, content: JSON.stringify(record) });
  }

  private async request(): Promise<AgentTurnRequest> {
    const [ability, memory] = await Promise.all([this.deps.ability(), this.deps.memory()]);
    const lastUser = [...this.messages].reverse().find((m) => m.role === "user" && !m.untrusted)?.content ?? "";
    const notes = (await memory.searchNotes(lastUser, { now: new Date() }, AGENT_LIMITS.notes)).map((n) => ({ id: n.id, kind: n.kind, text: n.text.slice(0, 2000) }));
    const pack = typeof this.deps.pack === "function" ? this.deps.pack() : this.deps.pack;
    // Not sent in private mode: there the conversation is all that goes.
    const ownWords = this.deps.privateMode ? [] : ((await this.deps.ownWords?.().catch(() => [])) ?? []);
    const body: AgentTurnRequest = {
      sessionId: this.sessionId,
      messages: this.messages.slice(-AGENT_LIMITS.messages),
      approvals: this.grants,
      clientResults: this.results,
      ability,
      notes,
      policy: this.deps.policy ?? DEFAULT_POLICY,
      ...(pack ? { pack } : {}),
      // The device's own date and time, so "Tuesday" and "next week" are worked out from the right day.
      localNow: localNowText(),
      ...(ownWords.length ? { ownWords: ownWords.slice(0, 3).map((w) => w.slice(0, 300)) } : {}),
      ...(this.deps.privateMode ? { privateMode: true } : {}),
      ...(this.steps > 0 ? { continuation: { steps: this.steps } } : {}),
    };
    // The oldest lines go first when the conversation is too big to send.
    while (body.messages.length > 1 && new TextEncoder().encode(JSON.stringify(body)).length > BODY_BUDGET) body.messages = body.messages.slice(1);
    return body;
  }

  private async turn(): Promise<void> {
    if (!this.deps.online()) return this.setStatus("offline");
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    const generation = this.generation;
    const current = () => generation === this.generation && !controller.signal.aborted;
    this.setStatus("running");

    let reason: string | null = null;
    let reported = 0;
    const toRun: { id: string; tool: string; args: unknown }[] = [];
    const sent = { grants: this.grants, results: this.results };
    let reached = false;
    try {
      await this.start();
      const body = await this.request();
      this.grants = [];
      this.results = [];
      const res = await this.deps.fetchImpl("/api/agent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      reached = true;
      if (!current()) return;
      if (!res.ok || !res.body) {
        this.push({ t: "stop", reason: "error", message: refusal(res.status) });
        return this.setStatus("error");
      }
      for await (const e of readEvents(res.body)) {
        if (!current()) return;
        this.push(e);
        if (e.t === "client_tool") toRun.push(e);
        if (e.t === "needs_approval") this.pending.set(e.action.id, e.action);
        if (e.t === "stop") {
          reason = e.reason;
          reported = e.steps ?? 0;
        }
      }
    } catch (err) {
      if (!current()) return;
      if (!reached) {
        // Nothing reached the server, so the person's answers are kept for the next try.
        this.grants = [...sent.grants, ...this.grants];
        this.results = [...sent.results, ...this.results];
        // The device is offline or the network is down.
        if (err instanceof TypeError || !this.deps.online()) return this.setStatus("offline");
      }
      return this.setStatus("error");
    }

    if (toRun.length) {
      const memory = await this.deps.memory();
      for (const c of toRun) {
        const result = await runClientTool(c.id, c.tool, c.args, memory, { profileId: this.profileId, kv: this.deps.kv, pack: typeof this.deps.pack === "function" ? this.deps.pack() : this.deps.pack });
        this.results.push(result);
        try {
          this.deps.onClientTool?.(c.tool, result);
        } catch {
          // The caller's refresh failing must not lose the result.
        }
      }
      if (!current()) return;
    }
    void this.persist();
    // The count only goes up: a turn that hands back a browser tool used at least one step,
    // whatever the server says.
    if (reason === "client_tool" || reason === "needs_approval") this.steps = Math.max(this.steps + (reason === "client_tool" ? 1 : 0), reported);
    if (this.pending.size) return this.setStatus("waiting_approval");
    if (this.results.length && this.steps >= AGENT_LIMITS.maxSteps) {
      // Out of steps: the browser stops going back on its own.
      this.results = [];
      this.push({ t: "stop", reason: "max_steps" });
      return this.setStatus("idle");
    }
    if (this.results.length) return this.turn();
    if (reason === null) {
      this.push({ t: "stop", reason: "error", message: FAILED_MESSAGE });
      return this.setStatus("error");
    }
    this.setStatus(reason === "error" ? "error" : "idle");
  }

  private async persist(): Promise<void> {
    // Off the record: nothing is written.
    if (!this.keeping() || this.unkept) return;
    const stored: Stored = { v: 1, sessionId: this.sessionId, messages: this.messages.slice(-AGENT_LIMITS.messages), events: this.events.slice(-KEEP_EVENTS) };
    try {
      await this.deps.kv.set(sessionKey(this.profileId), stored);
    } catch {
      // Not kept: the conversation still works for this visit.
    }
  }
}

/** What the browser uses when the caller passes nothing. */
function browserDeps(profileId: string): AgentSessionDeps {
  let memory: Promise<MemoryStore> | null = null;
  return {
    fetchImpl: (input, init) => fetchWithSession(input, init),
    // The same store the rest of the app has open for this profile (openProfileMemory shares it).
    memory: () =>
      (memory ??= import("@/lib/memory/browser").then(async ({ getBrowserRegistry, openProfileMemory }) => openProfileMemory(await getBrowserRegistry(), profileId))),
    async ability() {
      const [{ loadAbility, loadEnergy, dayKey }, { abilitySummary, capacityMode, routeHints }] = await Promise.all([
        import("@/harness/ability/store"),
        import("@/harness/ability/capacity"),
      ]);
      const profile = await loadAbility(profileId);
      const mode = capacityMode({ profile, energyToday: await loadEnergy(profileId, dayKey()) });
      return { summary: abilitySummary(profile, mode), mode, lowEnergy: routeHints(profile, mode).lowEnergy };
    },
    kv: idbKeyValue(),
    online: () => typeof navigator === "undefined" || navigator.onLine !== false,
    // The emergency message, only once the person has saved one of their own in Settings (not the default).
    async ownWords() {
      const { emergencyKey, DEFAULT_EMERGENCY_MESSAGE } = await import("@/harness/emergency/store");
      const card = await idbKeyValue().get<{ message?: unknown }>(emergencyKey(profileId));
      const message = typeof card?.message === "string" ? card.message.trim() : "";
      return message && message !== DEFAULT_EMERGENCY_MESSAGE ? [message] : [];
    },
  };
}

/**
 * The agent conversation for a profile: its events as they stream in, its status, and the person's
 * controls. `deps` (optional) replaces the browser's own storage, memory and network; it is read
 * when the profile's session is made.
 */
export function useAgentSession(profileId: string, deps?: Partial<AgentSessionDeps>): AgentSessionApi {
  const [current, setCurrent] = useState(() => ({ profileId, session: new AgentSession(profileId, { ...browserDeps(profileId), ...deps }) }));
  let session = current.session;
  if (current.profileId !== profileId) {
    session = new AgentSession(profileId, { ...browserDeps(profileId), ...deps });
    setCurrent({ profileId, session });
  }

  useEffect(() => {
    void session.start();
    return () => session.dispose();
  }, [session]);

  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  return { events: snapshot.events, status: snapshot.status, send: session.send, approve: session.approve, deny: session.deny, stop: session.stop, clear: session.clear };
}

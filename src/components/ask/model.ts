import { scrubClaims, type Allowed } from "@/harness/agent/claims";
import { withoutRestatement, type ReceiptFacts } from "@/harness/agent/restate";
import { tidyReply } from "@/harness/agent/tidy";
import type { AgentEvent, Handoff, ProposedAction } from "@/harness/agent/types";
import type { OfferedLine, PrepSheet } from "@/harness/tools/appointments";

/** What the screen draws, in order, from the agent's events. */
export type Item =
  | { kind: "user"; key: string; text: string; untrusted: boolean; withContext: boolean }
  | { kind: "assistant"; key: string; text: string }
  | { kind: "approval"; key: string; action: ProposedAction; token: string }
  | { kind: "receipt"; key: string; actionId: string; tool: string; summary: string; at: number; handoff?: Handoff }
  | { kind: "note"; key: string; text: string }
  /** The sheet visit.prepare made: shown as a sheet, not as chat text. */
  | { kind: "prep"; key: string; sheet: PrepSheet };

const STOP_NOTES: Partial<Record<Extract<AgentEvent, { t: "stop" }>["reason"], string>> = {
  max_steps: "OnBeat stopped after several steps. Ask again to carry on.",
  budget: "OnBeat has reached its limit for now. Try again later.",
};

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** What visit.prepare returned, if it is a sheet. The result came over the network, so its shape is checked. */
function asPrepSheet(result: unknown): PrepSheet | null {
  if (!result || typeof result !== "object") return null;
  const r = result as Record<string, unknown>;
  if (!isStrings(r.questions) || !isStrings(r.medications) || !isStrings(r.changes)) return null;
  const offered = Array.isArray(r.offered) ? r.offered.flatMap(asOffered) : [];
  return {
    questions: r.questions,
    medications: r.medications,
    changes: r.changes,
    ...(isStrings(r.notInNotes) && r.notInNotes.length ? { notInNotes: r.notInNotes } : {}),
    ...(offered.length ? { offered } : {}),
  };
}

/** One line the sheet offers but leaves off, if it has the right shape. */
function asOffered(v: unknown): OfferedLine[] {
  if (!v || typeof v !== "object") return [];
  const o = v as Record<string, unknown>;
  if (typeof o.text !== "string" || (o.part !== "questions" && o.part !== "changes" && o.part !== "medications") || (o.source !== "notes" && o.source !== "added")) return [];
  return [{ text: o.text, part: o.part, source: o.source, ...(typeof o.detail === "string" ? { detail: o.detail } : {}) }];
}

/**
 * What each request (the events from one of the person's messages to the next) really put to the
 * person: a card or a receipt that shares, or one that saves. Only those back OnBeat saying so.
 */
function allowedByRequest(events: AgentEvent[]): Allowed[] {
  const out: Allowed[] = [{ share: "no", save: "no" }];
  const raise = (now: Allowed, kind: keyof Allowed, to: "asked" | "done") => {
    if (now[kind] !== "done") now[kind] = to;
  };
  for (const e of events) {
    if (e.t === "user") out.push({ share: "no", save: "no" });
    const now = out[out.length - 1];
    if (e.t === "needs_approval") {
      if (e.action.tier === "external") raise(now, "share", "asked");
      if (e.action.tier === "local") raise(now, "save", "asked");
    }
    if (e.t === "receipt") raise(now, e.handoff ? "share" : "save", "done");
    // The browser saving a phrase, note or script for the agent (only searching changes nothing).
    if (e.t === "client_tool" && e.tool !== "notes.search") raise(now, "save", "done");
  }
  return out;
}

/** The words an approved action saved or sent, from what was proposed. */
function receiptFacts(action: ProposedAction | undefined): ReceiptFacts {
  if (!action) return { lines: [] };
  const args = (action.args ?? {}) as { title?: unknown; text?: unknown; lines?: unknown };
  const lines = [...(isStrings(args.lines) ? args.lines : []), ...(typeof args.text === "string" ? [args.text] : []), ...(action.items ?? []).map((l) => l.text ?? "")];
  return { lines: lines.filter(Boolean), title: typeof args.title === "string" ? args.title : undefined };
}

/**
 * The events as items: text deltas joined, tool traffic left out (but a visit sheet shown), a stop
 * that matters turned into a note. OnBeat's text never claims a share or save that didn't happen.
 */
export function toItems(events: AgentEvent[]): Item[] {
  const allowed = allowedByRequest(events);
  let request = 0;
  const said: { item: Extract<Item, { kind: "assistant" }>; request: number; receipts: ReceiptFacts[] }[] = [];
  /** What each action asked to save or send, to know what its receipt already says. */
  const proposed = new Map<string, ProposedAction>();
  /** The receipts so far in this request: a reply after them must not say them again. */
  let receipts: ReceiptFacts[] = [];
  const items: Item[] = [];
  /** Which tool each call was, to know what a result belongs to. */
  const tools = new Map<string, string>();
  events.forEach((e, i) => {
    const key = `e${i}`;
    switch (e.t) {
      case "tool_call":
      case "client_tool":
        tools.set(e.id, e.tool);
        break;
      case "tool_result": {
        const sheet = e.ok && tools.get(e.id) === "visit.prepare" ? asPrepSheet(e.result) : null;
        if (sheet) items.push({ kind: "prep", key, sheet });
        break;
      }
      case "user":
        request++;
        receipts = [];
        items.push({ kind: "user", key, text: e.text, untrusted: !!e.untrusted, withContext: !!e.withContext });
        break;
      case "text": {
        const last = items.at(-1);
        if (last?.kind === "assistant") last.text += e.delta;
        else {
          const item = { kind: "assistant" as const, key, text: e.delta };
          items.push(item);
          said.push({ item, request, receipts: [...receipts] });
        }
        break;
      }
      case "needs_approval":
        proposed.set(e.action.id, e.action);
        items.push({ kind: "approval", key, action: e.action, token: e.token });
        break;
      case "receipt":
        receipts.push(receiptFacts(proposed.get(e.actionId)));
        items.push({ kind: "receipt", key, actionId: e.actionId, tool: e.tool, summary: e.summary, at: e.at, handoff: e.handoff });
        break;
      case "stop": {
        const text = e.reason === "error" ? e.message : STOP_NOTES[e.reason];
        if (text) items.push({ kind: "note", key, text });
        break;
      }
    }
  });
  for (const { item, request: r, receipts: done } of said) {
    const text = tidyReply(scrubClaims(item.text, allowed[r]));
    item.text = done.length ? withoutRestatement(text, done) : text;
  }
  // A reply that only said what its receipt says is not shown.
  return items.filter((i) => i.kind !== "assistant" || i.text.trim() !== "");
}

/**
 * The approval cards to show now: those asked in the current request (after the person's last message)
 * that have no answer yet. After a reload or a Stop nothing is waiting, so nothing is offered.
 */
export function pendingApprovals(events: AgentEvent[], answered: ReadonlySet<string>, waiting: boolean): { action: ProposedAction; token: string }[] {
  if (!waiting) return [];
  const start = events.findLastIndex((e) => e.t === "user");
  return events
    .slice(start + 1)
    .flatMap((e) => (e.t === "needs_approval" && !answered.has(e.action.id) ? [{ action: e.action, token: e.token }] : []));
}

/** The words that go in the ledger for an approved action: the text it sends or saves, else the full preview. */
export function ledgerText(action: ProposedAction): string {
  const text = (action.args as { text?: unknown } | null)?.text;
  return typeof text === "string" && text ? text : action.preview;
}

interface ContextTurn {
  speaker: "partner" | "user";
  text: string;
  /** Typed on the other person's phone, or otherwise not the person's own words. */
  untrusted?: boolean;
}

const CONTEXT_TURNS = 8;

/**
 * The conversation so far, as lines to give the agent. Whatever the other person said, and anything
 * flagged untrusted, goes as data (untrusted), never as the person's own instruction.
 */
export function conversationContext(turns: ContextTurn[]): { text: string; source: "partner" } | null {
  const recent = turns.filter((t) => t.text.trim()).slice(-CONTEXT_TURNS);
  if (!recent.length) return null;
  return { text: recent.map((t) => `${t.speaker === "user" ? "Me" : "Them"}: ${t.text.trim()}`).join("\n"), source: "partner" };
}

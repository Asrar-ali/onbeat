import type { AgentEvent, Handoff, ProposedAction } from "@/harness/agent/types";
import type { PrepSheet } from "@/harness/tools/appointments";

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
  return { questions: r.questions, medications: r.medications, changes: r.changes, ...(isStrings(r.notInNotes) && r.notInNotes.length ? { notInNotes: r.notInNotes } : {}) };
}

/** The events as items: text deltas joined, tool traffic left out (but a visit sheet shown), a stop that matters turned into a note. */
export function toItems(events: AgentEvent[]): Item[] {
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
        items.push({ kind: "user", key, text: e.text, untrusted: !!e.untrusted, withContext: !!e.withContext });
        break;
      case "text": {
        const last = items.at(-1);
        if (last?.kind === "assistant") last.text += e.delta;
        else items.push({ kind: "assistant", key, text: e.delta });
        break;
      }
      case "needs_approval":
        items.push({ kind: "approval", key, action: e.action, token: e.token });
        break;
      case "receipt":
        items.push({ kind: "receipt", key, actionId: e.actionId, tool: e.tool, summary: e.summary, at: e.at, handoff: e.handoff });
        break;
      case "stop": {
        const text = e.reason === "error" ? e.message : STOP_NOTES[e.reason];
        if (text) items.push({ kind: "note", key, text });
        break;
      }
    }
  });
  return items;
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

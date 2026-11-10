import type { AssistantModelMessage, ModelMessage, ToolModelMessage } from "ai";
import { z } from "zod";
import { modelToolName } from "@/harness/tools/registry";
import { wrapUntrusted } from "./prompt";
import type { AgentMessage, ToolRecord } from "./types";

/** A tool call from an earlier turn, with its result once it has one. */
export interface PastCall {
  id: string;
  tool: string;
  args: unknown;
  /** Missing while the call waits for the browser or the person. */
  outcome?: { ok: boolean; result?: unknown; error?: string };
}

type Item = { kind: "user"; text: string } | { kind: "assistant"; text: string } | { kind: "call"; call: PastCall };

export interface History {
  items: Item[];
  /** Calls with no result yet, in order. */
  pending: PastCall[];
  /** What the person typed, oldest first. */
  userTexts: string[];
  /** Document text and the other person's lines, oldest first. */
  untrustedTexts: string[];
  /** The other person's latest line, or "". */
  partnerSaid: string;
}

const ToolRecordSchema = z.object({
  tool: z.string().max(60),
  args: z.unknown(),
  ok: z.boolean().optional(),
  result: z.unknown().optional(),
  error: z.string().max(1000).optional(),
});

function readRecord(content: string): ToolRecord | null {
  try {
    const parsed = ToolRecordSchema.safeParse(JSON.parse(content));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Reads the request's messages. A tool message that can't be read is dropped. */
export function readHistory(messages: AgentMessage[]): History {
  const items: Item[] = [];
  const calls = new Map<string, PastCall>();
  const userTexts: string[] = [];
  const untrustedTexts: string[] = [];
  let partnerSaid = "";

  for (const m of messages) {
    if (m.role === "tool") {
      const record = m.toolCallId ? readRecord(m.content) : null;
      if (!record || !m.toolCallId) continue;
      const call: PastCall = {
        id: m.toolCallId,
        tool: record.tool,
        args: record.args,
        outcome: record.ok === undefined ? undefined : { ok: record.ok, result: record.result, error: record.error },
      };
      // A call sent twice keeps its last state, in its first place.
      const existing = calls.get(call.id);
      if (existing) Object.assign(existing, call);
      else {
        calls.set(call.id, call);
        items.push({ kind: "call", call });
      }
    } else if (m.untrusted) {
      untrustedTexts.push(m.content);
      if (m.source === "partner") partnerSaid = m.content;
      items.push({ kind: "user", text: wrapUntrusted(m.content, m.source) });
    } else if (m.role === "user") {
      userTexts.push(m.content);
      items.push({ kind: "user", text: m.content });
    } else {
      items.push({ kind: "assistant", text: m.content });
    }
  }

  return { items, pending: [...calls.values()].filter((c) => !c.outcome), userTexts, untrustedTexts, partnerSaid };
}

/** Adds a model step (its text, then its calls) to the history, for the next step of the same turn. */
export function appendStep(history: History, text: string, calls: PastCall[]): void {
  if (text) history.items.push({ kind: "assistant", text });
  for (const call of calls) history.items.push({ kind: "call", call });
}

/** What the model is told about a call that never got a result (the turn resolves them all first). */
const NO_RESULT = "This wasn't done.";

/**
 * The history as AI SDK messages: each run of tool calls becomes one assistant message with the
 * calls (joined to the text before them) and one tool message with their results.
 */
export function toModelMessages(history: History): ModelMessage[] {
  const out: ModelMessage[] = [];
  let group: { assistant: AssistantModelMessage & { content: Exclude<AssistantModelMessage["content"], string> }; results: ToolModelMessage } | null = null;
  const flush = () => {
    if (group) out.push(group.results);
    group = null;
  };

  for (const item of history.items) {
    if (item.kind !== "call") {
      flush();
      out.push(item.kind === "user" ? { role: "user", content: item.text } : { role: "assistant", content: [{ type: "text", text: item.text }] });
      continue;
    }
    if (!group) {
      const last = out.at(-1);
      const assistant =
        last?.role === "assistant" && Array.isArray(last.content)
          ? (last as AssistantModelMessage & { content: Exclude<AssistantModelMessage["content"], string> })
          : ({ role: "assistant", content: [] } as AssistantModelMessage & { content: Exclude<AssistantModelMessage["content"], string> });
      if (assistant !== last) out.push(assistant);
      group = { assistant, results: { role: "tool", content: [] } };
    }
    const { call } = item;
    const toolName = modelToolName(call.tool);
    const outcome = call.outcome ?? { ok: false, error: NO_RESULT };
    group.assistant.content.push({ type: "tool-call", toolCallId: call.id, toolName, input: call.args ?? {} });
    group.results.content.push({
      type: "tool-result",
      toolCallId: call.id,
      toolName,
      output: { type: "json", value: (outcome.ok ? (outcome.result ?? null) : { error: outcome.error ?? "It didn't work." }) as never },
    });
  }
  flush();
  return out;
}

/** The fields of the latest successful form.extract in the history, as it gave them. */
export function formFieldsIn(history: History): { id: string; label: string }[] | undefined {
  let found: { id: string; label: string }[] | undefined;
  for (const item of history.items) {
    if (item.kind !== "call" || item.call.tool !== "form.extract" || !item.call.outcome?.ok) continue;
    const fields = (item.call.outcome.result as { fields?: unknown } | undefined)?.fields;
    if (!Array.isArray(fields)) continue;
    found = fields.flatMap((f) => (f && typeof f.id === "string" && typeof f.label === "string" ? [{ id: f.id, label: f.label }] : []));
  }
  return found;
}

import { simulateReadableStream, type LanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { ModelEntry } from "@/harness/router/types";

/**
 * A scripted model for the end-to-end tests (AGENT_MOCK=1, never in a production build). It reads
 * the last message and answers by rule:
 * - after a tool result: "Done: <tool>." (or "That didn't happen." when it failed)
 * - "/share <text>": hands <text> to handoff_share
 * - "/search <text>": calls notes_search
 * - "/draft <text>": calls message_draft
 * - "/script <title>: <line> | <line>": calls script_prepare
 * - "help me write what to tell my physio ...": calls script_prepare with a short physio script
 * - "physio tomorrow arm worse night": calls script_prepare with a restated line and one that adds
 *   "pain" (the no-invention gate tags both Added by OnBeat: neither is what was typed)
 * - "/wait": never answers (the browser's time limit and Cancel)
 * - a document (untrusted text with lines like "Name: ____"): document_read and form_extract, then
 *   form_fill from the notes in the prompt, then "Check each answer."
 * - anything else: "You said: <text>"
 */

export const MOCK_ENTRY: ModelEntry = {
  id: "mock:scripted",
  provider: "local",
  model: "scripted",
  tasks: ["agent.plan", "agent.check"],
  tools: true,
  vision: false,
  privacy: "device",
  quality: 1,
  cost: 0,
  firstTokenMs: 0,
};

type Prompt = Parameters<MockLanguageModelV4["doStream"]>[0]["prompt"];
type StreamPart = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>["stream"] extends ReadableStream<infer P> ? P : never;

const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 10, text: 10, reasoning: undefined } };

function textChunks(text: string): StreamPart[] {
  return [
    { type: "text-start", id: "t" },
    ...text.split(/(?<= )/).map((delta): StreamPart => ({ type: "text-delta", id: "t", delta })),
    { type: "text-end", id: "t" },
    { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage },
  ];
}

function callChunks(toolName: string, input: unknown): StreamPart[] {
  return [
    { type: "tool-call", toolCallId: `mock-${crypto.randomUUID()}`, toolName, input: JSON.stringify(input) },
    { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage },
  ];
}

function lastUserText(prompt: Prompt): string {
  const last = prompt.at(-1);
  if (last?.role !== "user") return "";
  return last.content.flatMap((p) => (p.type === "text" ? [p.text] : [])).join(" ");
}

const DOC = /<untrusted source="document">\n([\s\S]*?)\n<\/untrusted>/;
const FIELD_LINE = /^([A-Z][^:]{1,60}):\s*_*$/;
const DEADLINE = /\b(?:by|before|due)\b.*\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2}\b/i;

function documentIn(prompt: Prompt): string | null {
  for (const m of prompt) {
    if (m.role !== "user") continue;
    const found = DOC.exec(m.content.flatMap((p) => (p.type === "text" ? [p.text] : [])).join(" "));
    if (found) return found[1];
  }
  return null;
}

function toolsDone(prompt: Prompt): Set<string> {
  const done = new Set<string>();
  for (const m of prompt) {
    if (m.role === "tool") for (const p of m.content) if (p.type === "tool-result") done.add(p.toolName);
  }
  return done;
}

/** Notes as the prompt lists them: "- [kind] text". */
function notesIn(prompt: Prompt): string[] {
  const notes: string[] = [];
  for (const m of prompt) {
    if (m.role !== "system") continue;
    for (const line of m.content.split("\n")) {
      const text = /^- \[[a-z-]+\] (.+)$/.exec(line)?.[1];
      if (text) notes.push(text);
    }
  }
  return notes;
}

/** What the notes say for a field, by its label; "" when they don't. */
function fromNotes(label: string, notes: string[]): string {
  const find = (re: RegExp) => notes.map((n) => re.exec(n)?.[1]?.trim()).find(Boolean) ?? "";
  if (/birth|born/i.test(label)) return find(/(?:born (?:on )?|birthday is |date of birth is )([^.]+)/i);
  if (/phone|cell|mobile/i.test(label)) return find(/(?:cell|phone|mobile) is ([\d\s().+-]{7,})/i);
  if (/name/i.test(label)) return find(/(?:\bI'm|\bI am|my name is) ([A-Z][\p{L}'-]+(?: [A-Z][\p{L}'-]+)?)/u);
  return "";
}

/** A letter or form: read it, list its fields, then suggest answers from the notes. */
function documentAnswer(doc: string, prompt: Prompt): StreamPart[] {
  const done = toolsDone(prompt);
  const lines = doc.split("\n").map((l) => l.trim()).filter(Boolean);
  const labels = lines.flatMap((l) => FIELD_LINE.exec(l)?.[1] ?? []);
  if (!done.has("document_read")) {
    const sentences = lines.filter((l) => !FIELD_LINE.test(l)).join(" ").split(/(?<=[.!?])\s+/).slice(0, 3).join(" ");
    const plain = sentences.split(/\s+/).slice(0, 100).join(" ") || "This is a form.";
    const calls: StreamPart[] = [
      { type: "tool-call", toolCallId: `mock-${crypto.randomUUID()}`, toolName: "document_read", input: JSON.stringify({ plain: /[.!?]$/.test(plain) ? plain : `${plain}.`, keyPoints: [], deadlines: lines.filter((l) => DEADLINE.test(l)).slice(0, 3) }) },
    ];
    if (labels.length) {
      const fields = labels.map((label) => ({ label, kind: /date|birth/i.test(label) ? "date" : "text" }));
      calls.push({ type: "tool-call", toolCallId: `mock-${crypto.randomUUID()}`, toolName: "form_extract", input: JSON.stringify({ fields }) });
    }
    return [...calls, { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage }];
  }
  if (labels.length && !done.has("form_fill")) {
    const notes = notesIn(prompt);
    const proposals = labels.map((label, i) => {
      const value = fromNotes(label, notes);
      return { fieldId: `f${i + 1}`, label, value, source: value ? "note" : "ask" };
    });
    return callChunks("form_fill", { proposals });
  }
  return textChunks("Check each answer.");
}

function answer(prompt: Prompt): StreamPart[] {
  const doc = documentIn(prompt);
  if (doc !== null) return documentAnswer(doc, prompt);
  const last = prompt.at(-1);
  if (last?.role === "tool") {
    const result = last.content.find((p) => p.type === "tool-result");
    const failed = result?.type === "tool-result" && result.output.type === "json" && !!(result.output.value as { error?: unknown } | null)?.error;
    return textChunks(failed ? "That didn't happen." : `Done: ${result?.type === "tool-result" ? result.toolName : "tool"}.`);
  }
  const said = lastUserText(prompt).trim();
  const [, command, rest = ""] = /^\/(share|search|draft|script|wait)\s*([\s\S]*)$/.exec(said) ?? [];
  if (command === "share") return callChunks("handoff_share", { kind: "share", title: "From OnBeat", text: rest || "Hello" });
  if (command === "search") return callChunks("notes_search", { query: rest || "notes" });
  if (command === "draft") return callChunks("message_draft", { text: rest || "Hello" });
  if (!command && /^help me write what to tell my physio/i.test(said)) {
    return callChunks("script_prepare", { title: "Physio", lines: ["I use this device to talk.", "Please give me time to answer.", "Can you write that down for me?"] });
  }
  if (!command && /^physio tomorrow,? arm worse (?:at )?night$/i.test(said)) {
    return callChunks("script_prepare", { title: "Physio", lines: ["My arm is worse at night.", "My arm pain is worse at night."] });
  }
  if (command === "script") {
    const [title, ...lines] = rest.split(/[:|]/).map((x) => x.trim()).filter(Boolean);
    return callChunks("script_prepare", { title: title || "My script", lines: lines.length ? lines : ["Hello"] });
  }
  return textChunks(`You said: ${said}`);
}

/** "/wait" as the person's last message: a model that never answers (closed only when the turn is aborted). */
const waits = (prompt: Prompt) => /^\/wait\b/.test(lastUserText(prompt).trim());

export function scriptedModel(): LanguageModel {
  return new MockLanguageModelV4({
    doStream: async ({ prompt, abortSignal }) => ({
      stream: waits(prompt)
        ? new ReadableStream<StreamPart>({ start: (c) => abortSignal?.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError"))) })
        : simulateReadableStream({ chunks: answer(prompt) }),
    }),
  });
}

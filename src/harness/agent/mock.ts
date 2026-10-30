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

function answer(prompt: Prompt): StreamPart[] {
  const last = prompt.at(-1);
  if (last?.role === "tool") {
    const result = last.content.find((p) => p.type === "tool-result");
    const failed = result?.type === "tool-result" && result.output.type === "json" && !!(result.output.value as { error?: unknown } | null)?.error;
    return textChunks(failed ? "That didn't happen." : `Done: ${result?.type === "tool-result" ? result.toolName : "tool"}.`);
  }
  const said = lastUserText(prompt).trim();
  const [, command, rest = ""] = /^\/(share|search|draft)\s*([\s\S]*)$/.exec(said) ?? [];
  if (command === "share") return callChunks("handoff_share", { kind: "share", title: "From OnBeat", text: rest || "Hello" });
  if (command === "search") return callChunks("notes_search", { query: rest || "notes" });
  if (command === "draft") return callChunks("message_draft", { text: rest || "Hello" });
  return textChunks(`You said: ${said}`);
}

export function scriptedModel(): LanguageModel {
  return new MockLanguageModelV4({
    doStream: async ({ prompt }) => ({ stream: simulateReadableStream({ chunks: answer(prompt) }) }),
  });
}

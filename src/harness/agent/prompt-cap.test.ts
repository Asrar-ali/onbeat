// @vitest-environment node
import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";
import { capMessages, STEP_INPUT_CHARS } from "./prompt-cap";

const user = (n: number, c = "x"): ModelMessage => ({ role: "user", content: c.repeat(n) });
const assistant = (n: number): ModelMessage => ({ role: "assistant", content: [{ type: "text", text: "a".repeat(n) }] });

describe("capMessages", () => {
  it("leaves a short conversation alone", () => {
    const messages = [user(100), assistant(100), user(100)];
    expect(capMessages(messages, 500)).toBe(messages);
  });

  it("cuts the oldest messages first and keeps a total under 24,000 characters", () => {
    const messages = [user(9000, "1"), assistant(9000), user(9000, "2"), assistant(9000), user(5000, "3")];
    const out = capMessages(messages, 2000);
    expect(out.at(-1)).toBe(messages.at(-1));
    expect(out[0].role).toBe("user");
    const total = out.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : JSON.stringify(m.content).length), 2000);
    expect(total).toBeLessThanOrEqual(STEP_INPUT_CHARS);
    expect(out.length).toBeLessThan(messages.length);
  });

  it("never starts on a tool result or an answer without the question before it", () => {
    const call: ModelMessage = { role: "assistant", content: [{ type: "tool-call", toolCallId: "c", toolName: "notes_search", input: {} }] };
    const result: ModelMessage = { role: "tool", content: [{ type: "tool-result", toolCallId: "c", toolName: "notes_search", output: { type: "json", value: "y".repeat(12_000) } }] };
    const messages = [user(8000), call, result, assistant(8000), user(3000, "z")];
    const out = capMessages(messages, 1000);
    expect(out[0].role).toBe("user");
    expect(out.some((m) => m.role === "tool")).toBe(false);
  });

  it("always keeps the latest message from the person and what follows it, even when too big", () => {
    const messages = [user(100), assistant(100), user(30_000, "q"), assistant(500)];
    const out = capMessages(messages, 1000);
    expect(out).toEqual([messages[2], messages[3]]);
  });
});

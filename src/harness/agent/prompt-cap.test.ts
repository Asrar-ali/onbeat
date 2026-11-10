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

describe("capMessages keeps the person's words and the letter (round 2)", () => {
  const letter = (n: number, c = "L") => ({ role: "user", content: `<untrusted source="document">\n${c.repeat(n)}\n</untrusted>` }) as ModelMessage;
  const partner = (n: number) => ({ role: "user", content: `<untrusted source="partner">\n${"p".repeat(n)}\n</untrusted>` }) as ModelMessage;

  it("read-fill first turn, the request and then the letter: both stay", () => {
    const messages = [user(300, "r"), letter(16_000)];
    const out = capMessages(messages, 9000);
    expect(out).toEqual(messages);
  });

  it("a later turn keeps the latest question and the latest letter, and cuts older history first", () => {
    const messages = [user(6000, "1"), assistant(6000), letter(9000, "A"), assistant(4000), partner(5000), user(400, "q"), assistant(300), letter(9000, "B"), user(200, "z")];
    const out = capMessages(messages, 3000);
    expect(out).toContain(messages[7]);
    expect(out).toContain(messages[8]);
    expect(out).not.toContain(messages[0]);
    expect(out).not.toContain(messages[2]);
    expect(out[0].role).toBe("user");
  });

  it("does not take a document or the other person's line for the person's latest words", () => {
    const messages = [user(7000, "q"), assistant(7000), letter(6000), partner(6000)];
    const out = capMessages(messages, 9000);
    // The person's own request and the letter both survive; the older answer is what goes.
    expect(out).toContain(messages[0]);
    expect(out).toContain(messages[2]);
    expect(out).not.toContain(messages[1]);
  });

  it("keeps the tool calls and results that follow, whole", () => {
    const call: ModelMessage = { role: "assistant", content: [{ type: "tool-call", toolCallId: "c", toolName: "notes_search", input: {} }] };
    const result: ModelMessage = { role: "tool", content: [{ type: "tool-result", toolCallId: "c", toolName: "notes_search", output: { type: "json", value: "ok" } }] };
    const messages = [user(9000, "o"), letter(9000), user(100, "q"), call, result];
    const out = capMessages(messages, 9000);
    expect(out.slice(-3)).toEqual([messages[2], call, result]);
    expect(out).toContain(messages[1]);
  });
});

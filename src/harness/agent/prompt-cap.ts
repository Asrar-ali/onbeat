import type { ModelMessage } from "ai";

/** The most characters one model step is sent (instructions and messages together): about 6k tokens. */
export const STEP_INPUT_CHARS = 24_000;

const size = (m: ModelMessage) => (typeof m.content === "string" ? m.content.length : JSON.stringify(m.content).length);

/**
 * The messages that fit in `budget` characters once the instructions are paid for. The oldest go
 * first, whole, and the first one kept is always a message from the person, so a tool result is never
 * left without its call. The latest message from the person and what follows it (this turn's own
 * calls and results) always stay, so a long conversation never loses the question being answered.
 */
export function capMessages(messages: ModelMessage[], instructionChars: number, budget = STEP_INPUT_CHARS): ModelMessage[] {
  let total = messages.reduce((n, m) => n + size(m), instructionChars);
  if (total <= budget) return messages;
  const lastUser = messages.map((m) => m.role).lastIndexOf("user");
  let start = 0;
  while (total > budget && start < lastUser) {
    total -= size(messages[start]);
    start++;
    // Stop only on a message from the person: never start in the middle of a call and its result.
    while (start < lastUser && messages[start].role !== "user") {
      total -= size(messages[start]);
      start++;
    }
  }
  return messages.slice(start);
}

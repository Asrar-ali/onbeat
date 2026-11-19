import type { ModelMessage } from "ai";

/**
 * The most characters one model step is sent (instructions and messages together): about 3.5k tokens. With the
 * tool descriptions (about 3k) a step stays under Groq's free 8,000 tokens a minute, so a request is not
 * refused as too large and a few people can ask in the same minute. 24,000 (6k) was over it.
 */
export const STEP_INPUT_CHARS = 14_000;

/** The most characters of known facts sent to one health check. */
export const CHECK_FACT_CHARS = 4_000;

const size = (m: ModelMessage) => (typeof m.content === "string" ? m.content.length : JSON.stringify(m.content).length);
const isUntrusted = (m: ModelMessage) => m.role === "user" && typeof m.content === "string" && m.content.startsWith("<untrusted");
const isDocument = (m: ModelMessage) => isUntrusted(m) && (m.content as string).startsWith('<untrusted source="document"');
/** Plain words (no tool call or result) that can be dropped without leaving a call without its result. */
const plain = (m: ModelMessage) => m.role !== "tool" && (typeof m.content === "string" || (Array.isArray(m.content) && m.content.every((p) => p.type === "text")));

/**
 * The messages that fit in `budget` characters once the instructions are paid for. Two things always
 * stay: the latest message the PERSON wrote (a document or the other person's line also has the role
 * "user", but is wrapped in <untrusted>, so it is not taken for theirs) and the latest document, with
 * everything from the earlier of the two to the end (this turn's own calls and results). What goes is
 * the oldest history first, whole; the first message kept is a "user" one, so a tool result is never
 * left without its call. If that is still too much, the oldest plain messages between the two go next.
 */
export function capMessages(messages: ModelMessage[], instructionChars: number, budget = STEP_INPUT_CHARS): ModelMessage[] {
  let total = messages.reduce((n, m) => n + size(m), instructionChars);
  if (total <= budget) return messages;
  const person = messages.findLastIndex((m) => m.role === "user" && !isUntrusted(m));
  const doc = messages.findLastIndex(isDocument);
  const anchor = Math.max(0, Math.min(...[person, doc].filter((i) => i >= 0), messages.length - 1));
  let start = 0;
  while (total > budget && start < anchor) {
    total -= size(messages[start]);
    start++;
    // Stop only on a message from a user (the person, a letter or the other person): never in the middle of a call and its result.
    while (start < anchor && messages[start].role !== "user") {
      total -= size(messages[start]);
      start++;
    }
  }
  const kept = messages.slice(start);
  // Still too much: drop plain history between, oldest first, never the two that stay.
  const protectedMsgs = new Set([messages[person], messages[doc]].filter(Boolean));
  const out: ModelMessage[] = [];
  for (const m of kept) {
    if (total > budget && !protectedMsgs.has(m) && plain(m) && m !== kept.at(-1)) total -= size(m);
    else out.push(m);
  }
  return out;
}

/** The facts for a health check, newest first, cut to about `max` characters. */
export function capFacts<T extends { notes: { id: string; text: string }[]; userTexts: string[]; partnerSaid: string }>(src: T, max = CHECK_FACT_CHARS): T {
  let left = max;
  const take = (text: string) => {
    if (left <= 0) return null;
    const cut = text.length > left ? text.slice(0, left) : text;
    left -= cut.length;
    return cut;
  };
  // What the person just said first, then their notes; a note that no longer fits is dropped or cut.
  const userTexts: string[] = [];
  for (const t of [...src.userTexts].reverse()) {
    const cut = take(t);
    if (cut !== null) userTexts.unshift(cut);
  }
  const notes: { id: string; text: string }[] = [];
  for (const n of [...src.notes].reverse()) {
    const cut = take(n.text);
    if (cut !== null) notes.unshift({ ...n, text: cut });
  }
  return { ...src, userTexts, notes };
}

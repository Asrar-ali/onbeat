import type { ChoiceMode } from "./events";

const words = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

/** At least this share of the words, counting both lines, shared: the line is a shown reply that was changed. */
const EDITED_OVERLAP = 0.5;

/**
 * How a spoken line relates to the replies on screen. The text is looked at here and not kept:
 * the result is an index and a mode.
 */
export function classifyChoice(text: string, replies: readonly string[]): { index: number | null; mode: ChoiceMode } {
  const line = words(text);
  if (line.length === 0) return { index: null, mode: "typed" };
  const joined = line.join(" ");
  let best = -1;
  let bestScore = 0;
  for (let i = 0; i < replies.length; i++) {
    const reply = words(replies[i]);
    if (reply.join(" ") === joined) return { index: i, mode: "accepted" };
    const shared = new Set(reply.filter((w) => line.includes(w))).size;
    const union = new Set([...reply, ...line]).size;
    const score = union === 0 ? 0 : shared / union;
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  }
  return bestScore >= EDITED_OVERLAP ? { index: best, mode: "edited" } : { index: null, mode: "typed" };
}

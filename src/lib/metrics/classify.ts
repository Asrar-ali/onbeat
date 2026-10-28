import type { ChoiceMode } from "./events";

const words = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

/** At least this share of the shorter line's words are in the other, and at least MIN_SHARED words: a shown reply that was changed. */
const EDITED_OVERLAP = 0.75;
const MIN_SHARED = 2;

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
    // Adding words to a reply or cutting some from it both keep the shorter one inside the longer.
    const score = shared >= MIN_SHARED ? shared / Math.min(new Set(reply).size, new Set(line).size) : 0;
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  }
  return bestScore >= EDITED_OVERLAP ? { index: best, mode: "edited" } : { index: null, mode: "typed" };
}

/**
 * The replies shown since the other person last stopped, kept in memory only so a line typed from one
 * of them (replies change as you type) can still be recognised as an edit. Gone on reset or reload;
 * nothing here is stored.
 */
export class ShownReplies {
  private seen: { text: string; index: number }[] = [];

  add(replies: readonly string[]): void {
    replies.forEach((text, index) => {
      if (!this.seen.some((s) => s.text === text)) this.seen.push({ text, index });
    });
  }

  reset(): void {
    this.seen = [];
  }

  classify(text: string): { index: number | null; mode: ChoiceMode } {
    const found = classifyChoice(text, this.seen.map((s) => s.text));
    return found.index === null ? found : { index: this.seen[found.index].index, mode: found.mode };
  }
}

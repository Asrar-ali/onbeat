/**
 * A receipt card already says what was done ("Saved the script ... to your scripts"). A model often
 * follows it with a chat reply saying it again ("Your script has been saved. You can use these lines:
 * 1. ..."). This takes out of that reply what only repeats the receipt: the sentence that says it was
 * done, the lead-in to the lines, and the saved lines themselves. Whatever is new stays.
 * Pure, applied to text that comes after a receipt in the same request.
 */

/** What the receipt covered: the words the person saved or sent, and the title they went under. */
export interface ReceiptFacts {
  lines: string[];
  title?: string;
}

const SENTENCES = /[^.!?\n]+(?:[.!?]+|\n|$)/g;

/** A sentence that only says the action happened. */
const DONE_SAID = new RegExp(
  [
    String.raw`\b(?:has|have|had|is|was)\s+(?:now\s+|just\s+|been\s+)*(?:saved|added|stored|kept|shared|sent|opened|ready)\b`,
    String.raw`\bi(?:'ve|\s+have)?\s+(?:just\s+|now\s+)?(?:saved|added|stored|kept|shared|sent|opened)\b`,
    String.raw`\b(?:saved|added|stored)\b[^.!?\n]*\b(?:to|in|under)\s+(?:your|the)\s+(?:scripts?|notes?|phrases?|record)\b`,
    String.raw`\bin\s+your\s+(?:scripts|notes|phrases)\s+now\b`,
    String.raw`^\s*(?:done|saved|all\s+set|all\s+done|there\s+you\s+go|okay|ok|great)\W*$`,
  ].join("|"),
  "i",
);
/** The words that lead into the lines the receipt already shows. */
const LEAD_IN = /^\s*(?:you\s+can\s+(?:now\s+)?(?:use|say|read)\s+(?:these|the\s+following|them)|here\s+(?:are|is)\s+(?:the|your|what)|the\s+(?:lines|script)\s+(?:are|is|say|says|include|includes)|these\s+(?:are|lines)|it\s+(?:has|includes|says|contains))\b/i;
/** Something to say next: kept, even in a sentence that also says it was done. */
const OFFER = /\?\s*$|^\s*(?:let\s+me\s+know|if\s+you|want\s+me|would\s+you|anything\s+else|feel\s+free)\b/i;
const MARKER = /^\s*(?:\d+[.)]|[-*•])\s*/;

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const words = (s: string) => /\p{L}{2,}/u.test(s);

/**
 * The reply without what the receipt already said. Text that only restated it comes back as "",
 * text with something more keeps that, and text that repeats nothing is returned unchanged.
 */
export function withoutRestatement(text: string, facts: ReceiptFacts[]): string {
  const known = new Set(facts.flatMap((f) => f.lines.map(norm)).filter(Boolean));
  const titles = new Set(facts.map((f) => (f.title ? norm(f.title) : "")).filter(Boolean));
  const parts = text.match(SENTENCES) ?? [text];
  const drop = parts.map((sentence) => {
    const bare = sentence.replace(MARKER, "").trim();
    const n = norm(bare);
    if (n !== "" && (known.has(n) || titles.has(n))) return true;
    if (OFFER.test(bare)) return false;
    return DONE_SAID.test(bare) || (LEAD_IN.test(bare) && !words(bare.replace(LEAD_IN, "").replace(/\b(?:lines?|script|these|below|following)\b/gi, "")));
  });
  // A number left hanging goes with the line it numbered ("1." then the line), and stays with one that is kept.
  parts.forEach((sentence, i) => {
    if (/^\s*\d+[.)]?\s*$/.test(sentence) && (i + 1 >= parts.length || drop[i + 1])) drop[i] = true;
  });
  const dropped = drop.some(Boolean);
  const kept = parts.filter((_, i) => !drop[i]);
  if (!dropped) return text;
  const rest = kept.join("").replace(/\n{3,}/g, "\n\n").trim();
  return words(rest) ? rest : "";
}

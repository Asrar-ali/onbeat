/** A reading split into short parts for a tired reader: at most two sentences, and never a long run of words, in each. */
/** Sentence ends, closing quotes and brackets included. No lookbehind: older Safari does not run it. */
const SENTENCE_END = /([.!?]+["')\]]*)\s+/g;
const BREAK = "|~|";
const MAX_WORDS = 36;

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

export function chunkPlain(plain: string, perChunk = 2): string[] {
  const sentences = plain.replace(/\s+/g, " ").trim().replace(SENTENCE_END, `$1${BREAK}`).split(BREAK).filter(Boolean);
  const out: string[] = [];
  let current: string[] = [];
  for (const sentence of sentences) {
    if (current.length && (current.length >= perChunk || words([...current, sentence].join(" ")) > MAX_WORDS)) {
      out.push(current.join(" "));
      current = [];
    }
    current.push(sentence);
  }
  if (current.length) out.push(current.join(" "));
  return out;
}

/** A dose or amount of medicine in the text, so the screen can ask the person to check it against the paper. */
export const MENTIONS_DOSE = /\b\d+(?:[.,]\d+)?\s?(?:mg|mcg|µg|ml|g|iu|units?|tablets?|pills?|capsules?|drops?|puffs?)\b/i;

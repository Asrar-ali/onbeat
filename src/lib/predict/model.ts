/**
 * Word prediction that runs on this device. The model is word counts from the person's own lines: how often each
 * word was said, and which word followed which. It holds no sentences, only words, and only letters at that.
 */

export interface Model {
  version: 1;
  /** How often each word was said. */
  uni: Record<string, number>;
  /** For each word ("" is the start of a sentence), how often each word came straight after it. */
  bi: Record<string, Record<string, number>>;
}

export interface Prediction {
  /** What the chip shows and inserts. */
  word: string;
}

/** Counts kept at most, so the stored model stays small. */
const MAX_WORDS = 4000;
const MAX_PER_WORD = 12;
const SHOWN = 3;

export const emptyModel = (): Model => ({ version: 1, uni: {}, bi: {} });
export const isEmpty = (m: Model) => Object.keys(m.uni).length === 0;

/** The words in some text: letters and apostrophes only, lower-cased. Numbers and symbols are not kept. */
export function wordsOf(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}][\p{L}'’]*/gu) ?? []).map((w) => w.replace(/’/g, "'").replace(/^'+|'+$/g, "")).filter(Boolean);
}

/** A sentence's words, each with the word before it ("" for the first). */
function pairsOf(text: string): [string, string][] {
  const out: [string, string][] = [];
  for (const sentence of text.split(/[.!?\n]+/)) {
    let prev = "";
    for (const w of wordsOf(sentence)) {
      out.push([prev, w]);
      prev = w;
    }
  }
  return out;
}

/** Drops the rarest words when the model grows past its size. */
function trim(m: Model): Model {
  const words = Object.keys(m.uni);
  if (words.length <= MAX_WORDS) return m;
  const keep = new Set(words.toSorted((a, b) => m.uni[b] - m.uni[a]).slice(0, Math.floor(MAX_WORDS * 0.8)));
  const uni: Model["uni"] = {};
  for (const w of keep) uni[w] = m.uni[w];
  const bi: Model["bi"] = {};
  for (const [prev, next] of Object.entries(m.bi)) {
    if (prev !== "" && !keep.has(prev)) continue;
    const kept = Object.entries(next).filter(([w]) => keep.has(w));
    if (kept.length) bi[prev] = Object.fromEntries(kept);
  }
  return { version: 1, uni, bi };
}

/** A new model that has also learned this text. The old one is not changed. */
export function learn(m: Model, text: string): Model {
  const pairs = pairsOf(text);
  if (!pairs.length) return m;
  const uni = { ...m.uni };
  const bi = { ...m.bi };
  for (const [prev, w] of pairs) {
    uni[w] = (uni[w] ?? 0) + 1;
    const row = { ...(bi[prev] ?? {}) };
    row[w] = (row[w] ?? 0) + 1;
    const entries = Object.entries(row);
    if (entries.length > MAX_PER_WORD) {
      entries.sort((a, b) => b[1] - a[1]);
      bi[prev] = Object.fromEntries(entries.slice(0, MAX_PER_WORD));
    } else bi[prev] = row;
  }
  return trim({ version: 1, uni, bi });
}

/** Up to three words for what is typed so far: finishes the word being typed, or says what may come next. */
export function predict(m: Model, seed: readonly string[], starters: Readonly<Record<string, string[]>>, fullText: string, caret: number = fullText.length): Prediction[] {
  const text = fullText.slice(0, Math.max(0, Math.min(caret, fullText.length)));
  // The caret is inside a word: nothing is offered, so nothing the person typed after the caret is in the way.
  if (/^[\p{L}'’]/u.test(fullText.slice(text.length))) return [];
  // An empty box shows nothing: suggestions start once something is typed.
  if (text.trim() === "") return [];
  // After a number or a hyphen the person is typing something that is not a word from the list.
  if (/[\d-]$/.test(/\S+$/.exec(text)?.[0] ?? "")) return [];
  if (/[.!?]$/.test(text.trimEnd()) && !/\s$/.test(text)) return [];
  const partial = /[\p{L}'’]+$/u.exec(text)?.[0] ?? "";
  const before = partial ? text.slice(0, text.length - partial.length) : text;
  const sentence = before.split(/[.!?\n]/).pop() ?? "";
  const prevWords = wordsOf(sentence);
  const prev = prevWords.length ? prevWords[prevWords.length - 1] : "";
  // A sentence just ended with a space after it, or the box is empty: a new sentence starts.
  const starts = prev === "";
  const cap = (w: string) => (w === "i" || w.startsWith("i'") ? "I" + w.slice(1) : starts ? w.charAt(0).toUpperCase() + w.slice(1) : w);
  const scores = new Map<string, number>();
  const bump = (w: string, by: number) => scores.set(w, (scores.get(w) ?? 0) + by);

  if (partial) {
    const low = partial.toLowerCase().replace(/’/g, "'");
    const next = m.bi[prev] ?? {};
    for (const [w, n] of Object.entries(m.uni)) if (w.startsWith(low) && w !== low) bump(w, 1000 + n * 10 + (next[w] ?? 0) * 40);
    const seedBoost = (starters[prev] ?? []).map((w) => w.toLowerCase());
    let rank = 0;
    for (const w of seed) {
      if (w.startsWith(low) && w !== low) bump(w, 1 + (seedBoost.includes(w) ? 30 : 0) + Math.max(0, 20 - rank++) / 20);
    }
    // Words the person said before the built-in list: scored above by the 1000 base.
  } else {
    const next = m.bi[prev] ?? {};
    for (const [w, n] of Object.entries(next)) bump(w, 1000 + n);
    const given = starters[prev] ?? [];
    given.forEach((w, i) => bump(w.toLowerCase(), 10 - i));
    // After a known word with nothing learned yet, nothing is guessed from the whole list.
  }
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, SHOWN)
    .map(([w]) => ({ word: partial ? withCase(partial, w) : cap(w) }));
}

/** The chip for a completion shows the word the way the person began it (a capital stays a capital). */
function withCase(partial: string, word: string): string {
  const first = partial.charAt(0);
  const w = word === "i" || word.startsWith("i'") ? "I" + word.slice(1) : word;
  return first !== first.toLowerCase() ? w.charAt(0).toUpperCase() + w.slice(1) : w;
}

/**
 * The text after choosing a word at the caret, and where the caret goes (after the word and its space). The typed
 * letters and everything after the caret are kept exactly; only the rest of the word and a space are added.
 */
export function applyPrediction(text: string, word: string, caret: number = text.length): { text: string; caret: number } {
  const at = Math.max(0, Math.min(caret, text.length));
  const before = text.slice(0, at);
  const tail = text.slice(at);
  const partial = /[\p{L}'’]+$/u.exec(before)?.[0] ?? "";
  const head =
    partial && word.toLowerCase().startsWith(partial.toLowerCase())
      ? before + word.slice(partial.length)
      : before + (before === "" || /\s$/.test(before) ? "" : " ") + word;
  // A space is added unless one (or a full stop, comma and so on) already follows.
  if (/^\s/.test(tail)) return { text: head + tail, caret: head.length + 1 };
  if (/^[.,!?;:]/.test(tail)) return { text: head + tail, caret: head.length };
  return { text: head + " " + tail, caret: head.length + 1 };
}

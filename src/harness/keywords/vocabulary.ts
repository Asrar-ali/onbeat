import type { Note } from "@/lib/types";
import { KEYWORD_MAX_CHARS } from "./protocol";

/** Everyday words a person often needs, offered as chips. "no" and "don't" are here so a negation is always the person's own. */
const CORE: Record<string, readonly string[]> = {
  en: ["yes", "no", "don't", "help", "water", "tea", "food", "pain", "tired", "cold", "hot", "bathroom", "home", "more", "stop", "sleep"],
};

/** Words in someone's line that say nothing on their own, so they are not offered. */
const SKIP = new Set([
  "the", "and", "you", "your", "are", "was", "were", "have", "has", "had", "does", "did", "what", "when", "where", "which", "who", "whom",
  "why", "how", "this", "that", "these", "those", "there", "here", "with", "for", "from", "can", "could", "would", "should", "will", "shall",
  "may", "might", "must", "any", "some", "about", "been", "being", "its", "it's", "just", "like", "please", "okay", "not", "but", "our", "they",
  "them", "their", "then", "than", "too", "very", "much", "many", "again", "still",
]);

export function coreWords(pack: string | undefined): readonly string[] {
  return CORE[pack ?? "en"] ?? CORE.en;
}

/** The words in what the other person just said that the person might answer with, in the order said, no repeats. */
export function wordsFromLine(line: string | undefined, max = 4): string[] {
  const out: string[] = [];
  for (const word of (line ?? "").toLowerCase().match(/[\p{L}][\p{L}'-]*/gu) ?? []) {
    const w = word.replace(/^['-]+|['-]+$/g, "");
    if (w.length < 3 || w.length > KEYWORD_MAX_CHARS || SKIP.has(w) || out.includes(w)) continue;
    out.push(w);
    if (out.length >= max) break;
  }
  return out;
}

/** Not offered as a word to say: the picker's own name. */
const NOT_CHIPS = new Set(["words"]);

/**
 * Names from the most recently changed notes (the person's or place's name, never the note's own text, such as
 * "Maria: my physio"). A name appears once, whatever its case, and the picker's own name is never one.
 */
export function wordsFromNotes(notes: readonly Note[], max = 6): string[] {
  const out: string[] = [];
  for (const note of [...notes].sort((a, b) => b.updatedAt - a.updatedAt)) {
    for (const entity of note.entities) {
      const w = entity.trim().replace(/[.!:]+$/, "");
      if (w && w.length <= KEYWORD_MAX_CHARS && !w.includes(":") && !NOT_CHIPS.has(w.toLowerCase()) && !out.some((o) => o.toLowerCase() === w.toLowerCase())) out.push(w);
    }
    if (out.length >= max) break;
  }
  return out.slice(0, max);
}

/**
 * The chips to offer: words from what was just said first, then names and short notes, then everyday
 * words. No word appears twice, whatever its case.
 */
export function chipWords(args: { notes: readonly Note[]; lastPartnerLine?: string; pack?: string }): string[] {
  const out: string[] = [];
  for (const w of [...wordsFromLine(args.lastPartnerLine), ...wordsFromNotes(args.notes), ...coreWords(args.pack)]) {
    if (!NOT_CHIPS.has(w.toLowerCase()) && !out.some((o) => o.toLowerCase() === w.toLowerCase())) out.push(w);
  }
  return out;
}

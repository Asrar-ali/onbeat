import { normalize } from "@/lib/text";
import { claimKind, claimSupported, extractClaims } from "@/lib/suggest/validate";

export type MeaningProblem = "negation" | "number" | "name" | "health" | "date";

/**
 * Words that turn a meaning around, as whole words. "n't" endings and the same words written without
 * the apostrophe ("cant", "isnt") count too. The one list for the meaning guard and the no-invention gate.
 */
export const NEGATION_WORDS = [
  "not", "no", "never", "none", "nobody", "nothing", "nowhere", "neither", "nor", "without", "unable", "hardly", "barely",
  "rarely", "seldom", "refuse", "refuses", "refused", "refusing", "nope", "nah", "stopped", "cannot", "cant", "wont",
  "dont", "doesnt", "didnt", "isnt", "arent", "wasnt", "werent", "havent", "hasnt", "hadnt", "shouldnt", "wouldnt",
  "couldnt", "mustnt", "ain't", "aint",
] as const;

/** Words and endings that turn a meaning around. "no" and "know" differ because only whole words count. */
const NEGATION = new RegExp(`(?<![\\p{L}'])(?:${NEGATION_WORDS.join("|")})(?![\\p{L}'])|n't(?![\\p{L}])`, "u");

/** Every form of a plain "not" ("isn't", "isnt", "cannot", "won't") is one word to the gate. */
const PLAIN_NOT = /^(?:not|cannot|cant|wont|dont|doesnt|didnt|isnt|arent|wasnt|werent|havent|hasnt|hadnt|shouldnt|wouldnt|couldnt|mustnt|ain't|aint)$|n't$/;
const NEGATION_SET: ReadonlySet<string> = new Set(NEGATION_WORDS);

/**
 * The negation a single word (lower case, as tokenize gives it) carries: "not" for every form of not,
 * the word itself for the others ("never", "unable", "without"), or null for a word that negates nothing.
 */
export function negationWord(word: string): string | null {
  if (PLAIN_NOT.test(word)) return "not";
  if (NEGATION_SET.has(word)) return word.startsWith("refus") ? "refuse" : word;
  return null;
}

function negates(text: string): boolean {
  return NEGATION.test(normalize(text));
}

/**
 * Checks that a sentence built from a person's few words says nothing more than they did. It adds no
 * negation (unless a keyword is one), and no number, name, health term or date that the keywords or
 * the person's notes do not give. Those details are found and matched the same way the reply guard
 * does it (extractClaims, claimSupported). The reason is the first problem found.
 */
export function meaningGuard(sentence: string, keywords: string[], notes: string[]): { ok: boolean; reason?: MeaningProblem } {
  if (negates(sentence) && !keywords.some(negates)) return { ok: false, reason: "negation" };
  const source = [...keywords, ...notes].join("\n");
  for (const claim of extractClaims(sentence)) {
    if (!claimSupported(claim, source)) return { ok: false, reason: claimKind(claim) };
  }
  return { ok: true };
}

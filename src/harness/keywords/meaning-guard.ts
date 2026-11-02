import { normalize } from "@/lib/text";
import { claimKind, claimSupported, extractClaims } from "@/lib/suggest/validate";

export type MeaningProblem = "negation" | "number" | "name" | "health" | "date";

/** Words and endings that turn a meaning around. "no" and "know" differ because only whole words count. */
const NEGATION = /(?<![\p{L}'])(?:not|no|never|none|nobody|nothing|nowhere|neither|nor|without|unable|hardly|barely|rarely|seldom|refus(?:e|es|ed|ing)|nope|nah|stopped|cannot|cant|wont|dont|doesnt|didnt|isnt|arent|wasnt|werent|havent|hasnt|hadnt|shouldnt|wouldnt|couldnt|mustnt|ain't)(?![\p{L}'])|n't(?![\p{L}])/u;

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

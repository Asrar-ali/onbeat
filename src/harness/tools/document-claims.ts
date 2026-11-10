import { normalize } from "@/lib/text";
import { claimKind, claimSupported, extractClaims } from "@/lib/suggest/validate";

/** "diagnosed with diabetes", "suffers from asthma", "history of stroke": the condition named after the phrase. */
const CONDITION = /\b(?:diagnos(?:ed|is)(?:\s+(?:with|of|as))?|suffer(?:s|ed|ing)?\s+from|living\s+with|history\s+of)\s+(?:(?:a|an|the|my|type|stage)\s+)*([\p{L}][\p{L}-]{2,})/giu;

/**
 * The first number, date, dose, health word (a medicine, an allergen, a body part) or named condition
 * in `text` that `source` does not say, or undefined when the source backs them all. Names are not
 * checked here: a plain reading may call a sender "the clinic". The lower-case word "may" is the
 * verb, not the month.
 */
export function unbackedFact(text: string, source: string): string | undefined {
  const claim = extractClaims(text).find((c) => {
    if (c === "may") return false;
    if (claimKind(c) === "name") return false;
    return !claimSupported(c, source);
  });
  if (claim) return claim;
  const words = new Set(normalize(source).split(/\s+/));
  for (const m of text.matchAll(CONDITION)) if (!words.has(normalize(m[1]))) return m[1];
  return undefined;
}

import { claimKind, claimSupported, extractClaims } from "@/lib/suggest/validate";

/**
 * The first number, date, dose or health word (a medicine, a condition) in `text` that `source` does
 * not say, or undefined when the source backs them all. Names are not checked here: a plain reading
 * may call a sender "the clinic". The lower-case word "may" is the verb, not the month.
 */
export function unbackedFact(text: string, source: string): string | undefined {
  return extractClaims(text).find((claim) => {
    if (claim === "may") return false;
    if (claimKind(claim) === "name") return false;
    return !claimSupported(claim, source);
  });
}

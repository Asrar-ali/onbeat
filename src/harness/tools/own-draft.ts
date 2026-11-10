import { asTyped, symptomOf } from "@/harness/policy/grounding";
import { normalize, tokenize } from "@/lib/text";

/** Shown on a draft card when none of the model's own sentences could be kept. */
export const NO_DRAFT = "I could not make a draft from these words. Edit your line or type a new one.";

const FEELING = /^(?:feel|feels|feeling|felt|sad|happy|scared|worried|worry|afraid|upset|angry|frustrated|sorry|nervous|lonely|stressed|unwell|ill|awful|terrible|miserable)$/;
const TIME = /^(?:\d[\d:.]*|am|pm|today|tonight|tomorrow|yesterday|morning|afternoon|evening|night|nights|week|weeks|month|months|day|days|hour|hours|ago|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|since|until|always|never|lately|recently)$/;

/** The person's last turn, if it can stand as the first line of a draft: it must say something. */
export function lastTurn(userTexts: string[]): string | undefined {
  const last = userTexts.at(-1)?.trim();
  return last && tokenize(last).some((w) => w.length > 2 && !/^(?:yes|yeah|yep|the|and|please|thanks|thank|okay|not|you)$/.test(w)) ? last : undefined;
}

/**
 * True when a model sentence states a symptom, a feeling or a time the person did not give (typed
 * or in their notes). Such a sentence is dropped from a draft, never offered even unticked.
 */
export function statesUntyped(sentence: string, backing: string[]): boolean {
  const known = new Set(backing.flatMap((t) => tokenize(t)));
  const knownFamilies = new Set([...known].flatMap((w) => symptomOf(w) ?? []));
  return tokenize(sentence).some((w) => {
    if (known.has(w)) return false;
    const fam = symptomOf(w);
    if (fam) return !knownFamilies.has(fam);
    return FEELING.test(w) || TIME.test(w);
  });
}

/**
 * A draft as the person's last turn first (whole, word for word), then the model's sentences that
 * survive. `dropped` is how many model sentences were removed; `kept` how many survive.
 */
export function ownDraft(text: string, split: (t: string) => string[], userTexts: string[], backing: string[]): { text: string; dropped: number; kept: number } {
  const last = lastTurn(userTexts);
  if (!last) return { text, dropped: 0, kept: 0 };
  const own = asTyped(last);
  let rest = text.trim();
  // Idempotent: a draft that already starts with the turn has it taken off first.
  if (asTyped(rest.slice(0, last.length)) === own && rest.length >= last.length) rest = rest.slice(last.length).replace(/^[\s.!]+/, "");
  const model = split(rest);
  const sources = [...userTexts, ...backing];
  const survivors: string[] = [];
  let dropped = 0;
  for (const s of model) {
    if (asTyped(s) === own || normalize(s).trim() === normalize(last).trim()) continue;
    if (statesUntyped(s, sources)) dropped++;
    else survivors.push(s);
  }
  return { text: [last, ...survivors].join(" "), dropped, kept: survivors.length };
}

/** The lines of an own-first draft: the person's turn whole, then each later sentence. */
export function draftLines(text: string, split: (t: string) => string[], userTexts: string[]): string[] {
  const last = lastTurn(userTexts);
  if (last && text.startsWith(last)) {
    const rest = text.slice(last.length).replace(/^\s+/, "");
    return [last, ...split(rest)];
  }
  return split(text);
}

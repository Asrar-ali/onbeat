import { normalize, tokenize } from "@/lib/text";
import { COMMON_WORDS } from "./common-words";
import { doseClaims, doseSupported, healthTerm, isDose, isHealthClaim } from "./health-terms";

const DAYS_AND_MONTHS = new Set([
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "january", "february", "march", "april", "may", "june", "july", "august",
  "september", "october", "november", "december",
]);

/**
 * Days named relative to now. "today" is left out: it is always true and
 * shows up in everyday replies ("Not today, thanks").
 */
const RELATIVE_DAYS = new Set(["tomorrow", "yesterday", "tonight"]);

/** Relative time phrases that state when something happens, so they need a source. */
const RELATIVE_TIMES = /\b(?:(?:this|next|last) (?:week|weekend|month)|later today)\b/gi;

/** A full stop after these doesn't end a sentence, so the name after them is still checked. */
const SENTENCE_END = /(?<=[.!?])(?<!\b(?:Dr|Mr|Mrs|Ms)\.)\s+/;

const NEVER_NAMES = new Set(["i", "i'm", "i'll", "i've", "i'd", "ok", "okay", "dr", "mr", "mrs", "ms"]);

/**
 * Number words that state a quantity or time. "one" is left out on purpose:
 * "one moment", "the other one" and "one more" are everyday phrases.
 */
const NUMBER_WORDS = new Map<string, number>([
  ["two", 2], ["three", 3], ["four", 4], ["five", 5], ["six", 6], ["seven", 7],
  ["eight", 8], ["nine", 9], ["ten", 10], ["eleven", 11], ["twelve", 12],
  ["fifteen", 15], ["twenty", 20], ["thirty", 30], ["forty", 40], ["fifty", 50],
  ["hundred", 100], ["noon", 12], ["midnight", 12],
]);

const NUMBER = /\d+(?:[:.]\d+)?/g;
const WORD = /[\p{L}][\p{L}'\u2019-]*/gu;

function canonicalNumber(n: string): string {
  return n.replace(".", ":");
}

/**
 * Details that must be backed by a source: numbers and times, doses with units, day and
 * month names, relative days and time phrases (tomorrow, this week, later today),
 * medication names, allergens and body parts anywhere, and capitalised words that could
 * be names: any capitalised word after the first word of a sentence, and a capitalised
 * first word that is not an everyday word.
 */
export function extractClaims(text: string): string[] {
  const claims: string[] = [];
  for (const m of text.matchAll(NUMBER)) claims.push(canonicalNumber(m[0]));
  for (const m of text.matchAll(RELATIVE_TIMES)) claims.push(m[0].toLowerCase());
  claims.push(...doseClaims(text));
  for (const sentence of text.split(SENTENCE_END)) {
    const words = sentence.match(WORD) ?? [];
    words.forEach((word, i) => {
      const n = normalize(word).replace(/'s$/, "");
      if (NEVER_NAMES.has(n)) return;
      if (NUMBER_WORDS.has(n)) {
        claims.push(n);
        return;
      }
      if (DAYS_AND_MONTHS.has(n) || RELATIVE_DAYS.has(n) || healthTerm(n)) {
        claims.push(word.replace(/['\u2019]s$/, ""));
        return;
      }
      if (!/^\p{Lu}/u.test(word)) return;
      if (i > 0 || !COMMON_WORDS.has(normalize(word))) claims.push(word.replace(/['\u2019]s$/, ""));
    });
  }
  return claims;
}

/** What a claim from extractClaims is about, for callers that say why a sentence was refused. */
export function claimKind(claim: string): "number" | "health" | "date" | "name" {
  const lower = normalize(claim).replace(/'s$/, "");
  if (isDose(claim)) return "number";
  if (isHealthClaim(claim)) return "health";
  if (/^\d/.test(claim) || NUMBER_WORDS.has(lower)) return "number";
  if (DAYS_AND_MONTHS.has(lower) || RELATIVE_DAYS.has(lower) || new RegExp(`^(?:${RELATIVE_TIMES.source})$`, "i").test(claim)) return "date";
  return "name";
}

export function claimSupported(claim: string, sourceText: string): boolean {
  if (isDose(claim)) return doseSupported(claim, sourceText);
  if (/\s/.test(claim)) {
    const phrase = normalize(claim).split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return new RegExp(`(?<![\\p{L}\\d])${phrase.join("\\s+")}(?![\\p{L}\\d])`, "u").test(normalize(sourceText));
  }
  const sourceNumbers = [...sourceText.matchAll(NUMBER)].map((m) => canonicalNumber(m[0]));
  const words = (normalize(sourceText).match(WORD) ?? []).flatMap((w) => [w, w.replace(/'s$/, "")]);
  if (/^\d/.test(claim)) {
    if (sourceNumbers.includes(canonicalNumber(claim))) return true;
    // A plain "2" is backed by "two" in the source; a time like "2:30" needs its digits.
    if (!/^\d+$/.test(claim)) return false;
    return words.some((w) => NUMBER_WORDS.get(w) === Number(claim));
  }
  const target = normalize(claim).replace(/'s$/, "");
  if (words.includes(target)) return true;
  // Health words back each other in either number: "my knee" backs "both knees".
  const term = healthTerm(target);
  if (term) return words.some((w) => healthTerm(w) === term);
  const value = NUMBER_WORDS.get(target);
  if (value !== undefined) return sourceNumbers.includes(String(value)) || sourceNumbers.includes(`${value}:00`);
  // Days are often plural in notes ("Tuesdays") and singular in what people type ("Thursday"),
  // so either form backs the other.
  if (DAYS_AND_MONTHS.has(target) && words.includes(`${target}s`)) return true;
  const singular = target.replace(/s$/, "");
  return singular !== target && DAYS_AND_MONTHS.has(singular) && words.includes(singular);
}

/**
 * Phrases that state a history or a length of time. A model fills these in to sound natural ("It's my
 * first time", "I've been on it for a while", "I'm still on it"), and nobody checks them. A reply that says
 * one needs the same words in a cited note or in what you said (UX-06).
 */
const UNGROUNDED_PHRASES = new RegExp(
  "\\b(?:" +
    [
      "first time",
      "still (?:on|taking|using|doing) (?:it|them|that|this)",
      "for (?:a (?:while|long time|bit|few \\w+|couple of \\w+)|ages|years|months|weeks|days|some time|quite (?:a )?\\w+)",
      "(?:a )?(?:few|couple of|several) (?:days|weeks|months|years|hours)",
      "(?:for )?(?:a )?long time",
      // Digit forms of a length of time, a year, or a date: the partner's own words must not be echoed back as the person's history.
      "\\d+(?:\\.\\d+)?\\s*(?:days?|weeks?|months?|years?|hours?)",
      "since \\d{4}",
      "(?:in|on|from|during) (?:19|20)\\d{2}",
      "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.? \\d{1,2}(?:st|nd|rd|th)?(?:,? (?:19|20)\\d{2})?",
      "\\d{1,2}(?:st|nd|rd|th)? (?:of )?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*(?:,? (?:19|20)\\d{2})?",
      "\\d{4}-\\d{2}-\\d{2}",
      "\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?",
      "(?:ever )?since (?:last|the|then|yesterday|january|february|march|april|may|june|july|august|september|october|november|december|monday|tuesday|wednesday|thursday|friday|saturday|sunday)",
    ].join("|") +
    ")\\b",
  "gi",
);

/** The history and duration phrases a reply states, for a check against its sources. */
export function historyClaims(text: string): string[] {
  return [...text.matchAll(UNGROUNDED_PHRASES)].map((m) => m[0].toLowerCase());
}

export interface ValidationSources {
  notes: Map<string, string>;
  partnerSaid: string;
  typed: string;
  /** The situation line sent to the model (weekday, time of day, place and partner names). */
  context?: string;
  /** The other lines sent to the model, both speakers': they back names, days, times and numbers, not health details. */
  history?: string;
  /** Only the person's own lines: they, with cited notes, back history and durations. Falls back to `history`. */
  ownLines?: string;
}

export type ValidationResult = { ok: true } | { ok: false; reason: "unsupported-detail"; detail: string };

/**
 * The cited ids that name a note that was sent. Small models often cite ids that were never sent
 * (such as "t-me"); those are ignored, so they back nothing, and aren't a reason to drop the reply.
 */
export function knownNoteIds(noteIds: string[], sources: Pick<ValidationSources, "notes">): string[] {
  return noteIds.filter((id) => sources.notes.has(id));
}

export function validateReply(reply: { text: string; noteIds: string[] }, sources: ValidationSources): ValidationResult {
  const cited = knownNoteIds(reply.noteIds, sources);
  const sourceText = [...cited.map((id) => sources.notes.get(id) ?? ""), sources.partnerSaid, sources.typed, sources.context ?? ""].join("\n");
  // Earlier lines back names, days, times and numbers. A medication, dose, allergen or body part
  // needs a cited note, the line being answered or your typing: earlier lines include replies you chose.
  const withHistory = `${sourceText}\n${sources.history ?? ""}`;
  for (const claim of extractClaims(reply.text)) {
    if (!claimSupported(claim, isHealthClaim(claim) ? sourceText : withHistory)) return { ok: false, reason: "unsupported-detail", detail: claim };
  }
  // History and durations come only from a cited note or the person's own words (not the other person's).
  // What the other person said backs none of it: agreeing to their words is not the person's own history.
  const own = [...cited.map((id) => sources.notes.get(id) ?? ""), sources.typed, sources.ownLines ?? sources.history ?? ""].join("\n");
  for (const claim of historyClaims(reply.text)) {
    if (!claimSupported(claim, own)) return { ok: false, reason: "unsupported-detail", detail: claim };
  }
  return { ok: true };
}

export function isNearDuplicate(a: string, b: string): boolean {
  const ta = new Set(tokenize(a));
  const tb = new Set(tokenize(b));
  if (ta.size === 0 || tb.size === 0) return ta.size === tb.size;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  const union = ta.size + tb.size - shared;
  return shared / union >= 0.6 && (shared === ta.size || shared === tb.size || shared / union >= 0.8);
}

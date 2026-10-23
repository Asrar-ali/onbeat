import { normalize, tokenize } from "@/lib/text";
import { COMMON_WORDS } from "./common-words";
import { ALLERGENS, doseClaims, doseSupported, healthTerm, isDose } from "./health-terms";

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

export interface ValidationSources {
  notes: Map<string, string>;
  partnerSaid: string;
  typed: string;
  /** The situation line sent to the model (weekday, time of day, place and partner names). */
  context?: string;
  /** The earlier lines sent to the model, both speakers': the conversation backs what it said. */
  history?: string;
}

export type ValidationResult =
  | { ok: true }
  | { ok: false; reason: "unknown-note" | "unsupported-detail"; detail: string };

export function validateReply(reply: { text: string; noteIds: string[] }, sources: ValidationSources): ValidationResult {
  for (const id of reply.noteIds) {
    if (!sources.notes.has(id)) return { ok: false, reason: "unknown-note", detail: id };
  }
  const sourceText = [
    ...reply.noteIds.map((id) => sources.notes.get(id) ?? ""),
    sources.partnerSaid,
    sources.typed,
    sources.context ?? "",
    sources.history ?? "",
  ].join("\n");
  for (const claim of extractClaims(reply.text)) {
    if (!claimSupported(claim, sourceText)) return { ok: false, reason: "unsupported-detail", detail: claim };
  }
  return { ok: true };
}

/** What a reply to a health, identity or consent question says instead of an answer nothing backs (C7 stopgap). */
export const HOLD_ON_REPLY = "One moment, let me type that.";

/** Asks about the person's health, who they are, or their consent to care. Medication names and body parts count too. */
const SENSITIVE_TOPIC = new RegExp(
  `\\b(?:${[
    "pain(?:ful)?", "hurts?", "hurting", "sore", "aches?", "aching", "symptoms?", "allerg(?:y|ies|ic)", "medications?",
    "medicines?", "meds", "pills?", "doses?", "dosage", "breath(?:e|ing)?",
    "date of birth", "birth ?date", "dob", "born", "address", "phone number", "health card", "ohip", "insurance", "insured",
    "consent", "sign(?= (?:here|this|that|it|the|below|off|for)\\b)", "agree to", "permission", "procedures?", "treatments?",
  ].join("|")})\\b`,
  "i",
);

/** A question, or a request such as "Sign here": not the partner talking about themselves. */
const ASKS =
  /\?|^\s*(?:are|is|was|were|do|does|did|have|has|had|can|could|will|would|may|should|any|what|what's|when|where|which|who|how|how's|tell|please|sign|state)\b|\b(?:are|is|do|does|did|have|has|can|could|will|would|may)\s+(?:you|your|i|we|it|there)\b/i;

export function isSensitiveQuestion(partnerSaid: string): boolean {
  if (!ASKS.test(partnerSaid)) return false;
  return SENSITIVE_TOPIC.test(partnerSaid) || (normalize(partnerSaid).match(WORD) ?? []).some((w) => {
    const term = healthTerm(w);
    return term !== undefined && !ALLERGENS.has(term);
  });
}

/** Opens an answer, so a question that starts with one ("Yes, why?") still answers. */
const ANSWER_START = /^(?:yes|yeah|yep|yup|no|nope|nah|sure|absolutely|definitely|never|of course|ok|okay)\b/;
const NEUTRAL_PHRASE =
  "(?:not sure(?: yet)?|i'?m not (?:sure|certain)(?: yet)?|i don'?t know(?: yet)?|(?:just )?one moment|just a (?:moment|minute|second|sec)|give me a (?:moment|minute|second|sec)|let me (?:think|type)(?: about it| that| it)?|hold on|wait|pardon(?: me)?|sorry|thanks(?: for asking)?|thank you(?: for asking)?|please|um+|hmm+|oh|so)";
/** Says nothing about the person: "Not sure.", "One moment, please.", "Hmm, let me think." */
const NEUTRAL = new RegExp(`^${NEUTRAL_PHRASE}(?:\\s*,?\\s*${NEUTRAL_PHRASE})*$`);

/** A question back or a neutral reply, in every sentence. */
function saysNothingAboutThem(text: string): boolean {
  return text.split(/(?<=[.!?])\s+/).every((sentence) => {
    const s = normalize(sentence).trim();
    if (s.endsWith("?")) return !ANSWER_START.test(s);
    return NEUTRAL.test(s.replace(/[.!…]+$/, "").trim());
  });
}

/** The user's typed words back a reply that shares one, or that the word they are still typing starts. */
function typedBacks(typed: string, reply: string): boolean {
  const said = tokenize(typed);
  const words = tokenize(reply);
  const last = said.at(-1);
  if (!last) return false;
  return said.some((w) => words.includes(w)) || (last.length >= 2 && words.some((w) => w.startsWith(last)));
}

/**
 * The reply to show. When the partner asks about the person's health, identity or consent
 * to care, a reply that answers with nothing behind it (no cited note, nothing typed that
 * backs it) is replaced by HOLD_ON_REPLY. Questions back and neutral replies are kept.
 */
export function guardReply(reply: { text: string; noteIds: string[] }, sources: ValidationSources): { text: string; noteIds: string[] } {
  if (!isSensitiveQuestion(sources.partnerSaid)) return reply;
  if (reply.noteIds.length > 0 || typedBacks(sources.typed, reply.text) || saysNothingAboutThem(reply.text)) return reply;
  return { text: HOLD_ON_REPLY, noteIds: [] };
}

/** guardReply for a set of replies, keeping at most one HOLD_ON_REPLY. */
export function guardReplies(replies: { text: string; noteIds: string[] }[], sources: ValidationSources): { text: string; noteIds: string[] }[] {
  const out: { text: string; noteIds: string[] }[] = [];
  for (const reply of replies) {
    const shown = guardReply(reply, sources);
    if (shown.text === HOLD_ON_REPLY && out.some((r) => r.text === HOLD_ON_REPLY)) continue;
    out.push(shown);
  }
  return out;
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

import type { DraftNote } from "@/lib/profiles/notes";
import { ALLERGENS, BODY_PARTS, healthTerm } from "@/lib/suggest/health-terms";
import { normalize, tokenize } from "@/lib/text";

/**
 * Checks on the notes a model wrote from a document, before the person sees them (UX-19). A document
 * never suggests a medicine or a dose: such a note is left out (the person adds medicines
 * themselves). An allergy note is the one document line that says it, quoted word for word with
 * where it is from, or it is left out. A time relative to
 * the document ("in two weeks") becomes a date. A note that fails is left out and counted, never
 * shown half right.
 */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

const utc = (y: number, m: number, d: number): Date | null => {
  const date = new Date(Date.UTC(y, m, d));
  return date.getUTCMonth() === m && date.getUTCDate() === d ? date : null;
};
const monthIndex = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase());

/** The latest date the document gives that is not after today (a discharge date, not a birth date or a future visit), or null. */
export function documentDate(text: string, today: Date = new Date()): Date | null {
  const found: Date[] = [];
  const push = (d: Date | null) => d && found.push(d);
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2}) ${MONTH}\\.? (\\d{4})\\b`, "gi"))) push(utc(+m[3], monthIndex(m[2]), +m[1]));
  for (const m of text.matchAll(new RegExp(`\\b${MONTH}\\.? (\\d{1,2}),? (\\d{4})\\b`, "gi"))) push(utc(+m[3], monthIndex(m[1]), +m[2]));
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) push(utc(+m[1], +m[2] - 1, +m[3]));
  const past = found.filter((d) => d.getTime() <= today.getTime());
  return past.length ? past.reduce((a, b) => (b > a ? b : a)) : null;
}

/** "23 Sep 2026": the same in every browser and locale. */
export const dayText = (d: Date) => `${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const RELATIVE = /\b(?:in|within) (a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) (day|week|month)s?\b|\bnext (week|month)\b|\btomorrow\b/gi;

function shift(from: Date, n: number, unit: string): Date {
  const d = new Date(from);
  if (unit.startsWith("month")) d.setUTCMonth(d.getUTCMonth() + n);
  else d.setUTCDate(d.getUTCDate() + n * (unit.startsWith("week") ? 7 : 1));
  return d;
}

/** A medicine name (a health word that is not a body part or an allergen), in the form healthTerm gives. */
function medicineTerm(word: string): string | undefined {
  const term = healthTerm(normalize(word));
  return term && !BODY_PARTS.has(term) && !ALLERGENS.has(term) ? term : undefined;
}

/** The medicine names a note gives. */
function medicinesIn(text: string): string[] {
  return tokenize(text).filter((w) => !!medicineTerm(w));
}

/**
 * Words that make an allergy line not a plain statement that the person is allergic: a no, a never,
 * "none", a stop, a change, a past tense.
 */
const NOT_CURRENT =
  /\b(?:no|not|never|none|nil|n\/a|without|denies|denied|unknown|stop|stops|stopped|stopping|discontinu\w*|ceas\w*|suspend\w*|paus\w*|hold|holding|held|omit\w*|avoid\w*|don't|dont|previous|previously|old|was|were|chang\w*|increas\w*|reduc\w*|switch\w*|finished|cancel\w*|resolved|outgrown)\b|→|->|\bfrom\b.*\bto\b/i;

/** A dose: a number with mg, mcg, g, ml, units, tablets, pills, puffs or drops ("5 mg", "two tablets"). */
const DOSE_IN =
  /(?:\d(?:\.\d+)?\s?(?:mg|mcg|µg|μg|g|ml|units?|tablets?|pills?|puffs?|drops?)|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|half)\s(?:tablets?|pills?|puffs?|drops?))\b/i;
/** How a medicine is taken: a weight unit spelled out, "take", "daily", "twice", "times a day", "every 6 hours", "every morning". */
const REGIMEN_WORDS =
  /\b(?:milligrams?|micrograms?|grams?|take|takes|taking|daily|twice|times a day|once a day|per day|every other day|nightly|every \d+\s*(?:-|–|—|to)\s*\d+ hours?|every (?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve) hours?|every (?:morning|night|day))\b/i;
const MEDICINE_WORDS = /\b(?:medications?|medicines?|meds|pills?|tablets?|capsules?|prescription\w*)\b/i;

const namesOn = (line: string) => new Set([...line.matchAll(/[\p{L}][\p{L}\d-]*/gu)].flatMap((m) => medicineTerm(m[0]) ?? []));
const ALLERGY_SKIP = new Set(["allergy", "allergic", "allergies", "allergen", "allergens", "known", "with", "have", "from", "that"]);
const wordsOf = (text: string) => new Set(tokenize(text).filter((w) => w.length >= 4 && !ALLERGY_SKIP.has(w)));

/**
 * The one document line an allergy note can quote, word for word, or null. The line says "allerg",
 * has no dose, no medicine word, no medicine name before the allergy word ("Warfarin daily (allergy
 * check done)"), and none of the NOT_CURRENT words ("No known allergies"); it shares a word with the
 * note. Two different lines that would do are one too many.
 */
function allergyLine(doc: string, note: string): string | null {
  const mine = wordsOf(note);
  const fits = doc.split(/\r?\n/).map((l) => l.trim()).filter((l) => {
    const at = l.search(/allerg/i);
    if (at < 0 || NOT_CURRENT.test(l) || DOSE_IN.test(l) || MEDICINE_WORDS.test(l) || namesOn(l.slice(0, at)).size) return false;
    return [...wordsOf(l)].some((w) => mine.has(w));
  });
  const texts = new Set(fits);
  return texts.size === 1 ? [...texts][0] : null;
}

/** "letter.pdf" from a path; a long name is cut; no name is "your document". */
function sourceName(file?: string): string {
  const name = (file ?? "").split(/[\\/]/).pop()?.trim() ?? "";
  if (!name) return "your document";
  return name.length > 60 ? `${name.slice(0, 59)}…` : name;
}

type Checked = { ok: true; note: DraftNote } | { ok: false };

function checkOne(note: DraftNote, doc: string, date: Date | null, file?: string): Checked {
  let text = note.text.trim();
  // A time relative to the document goes stale: it becomes a date, or the note is left out.
  if (new RegExp(RELATIVE.source, "i").test(text)) {
    if (!date) return { ok: false };
    text = text.replace(RELATIVE, (_m, n?: string, unit?: string, nextUnit?: string) => {
      if (nextUnit) return `around ${dayText(shift(date, 1, nextUnit))}`;
      if (!unit) return `on ${dayText(shift(date, 1, "day"))}`;
      const count = NUMBERS[normalize(n ?? "")] ?? Number(n);
      return `around ${dayText(shift(date, count, unit))}`;
    });
  }

  // Documents never suggest medicines or doses: the person adds those themselves.
  if (DOSE_IN.test(text) || MEDICINE_WORDS.test(text) || REGIMEN_WORDS.test(text)) return { ok: false };
  if (/allerg/i.test(text)) {
    // An allergy is only ever one document line, quoted as it is.
    const line = allergyLine(doc, text);
    return line ? { ok: true, note: { ...note, text: `From ${sourceName(file)}: '${line}'` } } : { ok: false };
  }
  if (medicinesIn(text).length) return { ok: false };
  return { ok: true, note: text === note.text ? note : { ...note, text } };
}

/** The notes that pass, changed where they must be, and how many were left out. `file` names the document in a medicine note. */
export function checkDocumentNotes(notes: DraftNote[], doc: string, today: Date = new Date(), file?: string): { notes: DraftNote[]; dropped: number } {
  const date = documentDate(doc, today);
  const kept: DraftNote[] = [];
  for (const n of notes) {
    const r = checkOne(n, doc, date, file);
    if (r.ok) kept.push(r.note);
  }
  return { notes: kept, dropped: notes.length - kept.length };
}

import type { DraftNote } from "@/lib/profiles/notes";
import { ALLERGENS, BODY_PARTS, healthTerm } from "@/lib/suggest/health-terms";
import { normalize, tokenize } from "@/lib/text";
import { documentLabel } from "@/lib/profiles/document-notes";
import { unbackedFact } from "@/harness/tools/document-claims";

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

/** Every date written in the text: "23 Sep 2026", "Sep 23, 2026" or "2026-09-23". */
function datesIn(text: string): Date[] {
  const found: Date[] = [];
  const push = (d: Date | null) => d && found.push(d);
  for (const m of text.matchAll(new RegExp(`\\b(\\d{1,2}) ${MONTH}\\.? (\\d{4})\\b`, "gi"))) push(utc(+m[3], monthIndex(m[2]), +m[1]));
  for (const m of text.matchAll(new RegExp(`\\b${MONTH}\\.? (\\d{1,2}),? (\\d{4})\\b`, "gi"))) push(utc(+m[3], monthIndex(m[1]), +m[2]));
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) push(utc(+m[1], +m[2] - 1, +m[3]));
  return found;
}

const latest = (dates: Date[]) => dates.reduce<Date | null>((a, b) => (!a || b > a ? b : a), null);
/** A line that dates the document ("Date: ...", "Date of discharge: ..."), not a birth date. */
const DATE_LINE = /^\s*date(?!\s+of\s+birth)[^:\n]{0,20}:/i;
const HEAD_LINES = 8;
const BIRTH_LINE = /dob|d\.o\.b|born|birth/i;

/**
 * The date of the document, not after today, or null. A "Date:" line wins; then the latest date in the first
 * few lines (where a letter puts its date); then the latest date anywhere (a discharge date, not a birth date or
 * a future visit). A date mentioned in the body ("seen 3 Mar 2020") does not become the document's date while the head has one.
 */
export function documentDate(text: string, today: Date = new Date()): Date | null {
  const notAfterToday = (dates: Date[]) => dates.filter((d) => d.getTime() <= today.getTime());
  // A line about birth (DOB, born, birth) never dates the document, wherever it is.
  const lines = text.split(/\r?\n/).filter((l) => !BIRTH_LINE.test(l));
  text = lines.join("\n");
  return (
    latest(notAfterToday(lines.filter((l) => DATE_LINE.test(l)).flatMap(datesIn))) ??
    latest(notAfterToday(datesIn(lines.slice(0, HEAD_LINES).join("\n")))) ??
    latest(notAfterToday(datesIn(text)))
  );
}

/** "23 Sep 2026": the same in every browser and locale. */
export const dayText = (d: Date) => `${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const RELATIVE =
  /\b(?:in|within) (a|an|one|two|three|four|five|six|seven|eight|nine|ten|\d+) (day|week|month)s?\b|\bnext (week|month)\b|\btomorrow\b|\bnext (sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/gi;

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

type Checked = { ok: true; note: DraftNote } | { ok: false };

/** The earliest date a note gives (any of the written forms), or null: a past one makes an appointment note stale. */
function dateIn(text: string): Date | null {
  return datesIn(text).reduce<Date | null>((a, b) => (!a || b < a ? b : a), null);
}
const startOfDay = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
const APPOINTMENT = /\b(?:appointment|visit|follow-?up|review|check|see|seeing|scan|clinic|session|physio\w*|therapy|surgery|test)\b/i;

function checkOne(note: DraftNote, doc: string, date: Date | null, today: Date, file?: string): Checked {
  let text = note.text.trim();
  let resolved: Date | null = null;
  // A time relative to the document goes stale: it becomes a date (counted from the document's own date), or the note is left out.
  if (new RegExp(RELATIVE.source, "i").test(text)) {
    if (!date) return { ok: false };
    text = text.replace(RELATIVE, (_m, n?: string, unit?: string, nextUnit?: string, weekday?: string) => {
      if (weekday) {
        // The first such day after the document's date.
        const ahead = ((WEEKDAYS.indexOf(weekday.toLowerCase()) - date.getUTCDay() + 6) % 7) + 1;
        resolved = shift(date, ahead, "day");
        return `on ${dayText(resolved)}`;
      }
      if (nextUnit) return `around ${dayText((resolved = shift(date, 1, nextUnit)))}`;
      if (!unit) return `on ${dayText((resolved = shift(date, 1, "day")))}`;
      const count = NUMBERS[normalize(n ?? "")] ?? Number(n);
      return `around ${dayText((resolved = shift(date, count, unit)))}`;
    });
  }
  // An appointment whose date has already passed is no use to the person: it is left out.
  const given: Date | null = resolved ?? (APPOINTMENT.test(text) ? dateIn(text) : null);
  if (given && startOfDay(given) < startOfDay(today)) return { ok: false };

  // Documents never suggest medicines or doses: the person adds those themselves.
  if (DOSE_IN.test(text) || MEDICINE_WORDS.test(text) || REGIMEN_WORDS.test(text)) return { ok: false };
  if (/allerg/i.test(text)) {
    // An allergy is only ever one document line, quoted as it is.
    const line = allergyLine(doc, text);
    return line ? { ok: true, note: { ...note, text: `From ${documentLabel(file)}: '${line}'` } } : { ok: false };
  }
  if (medicinesIn(text).length) return { ok: false };
  // A health fact, number, day or date the document does not say came from the model: the note is left out.
  // The note as the model wrote it is checked, before a relative time became a date.
  if (unbackedFact(note.text, doc) !== undefined) return { ok: false };
  return { ok: true, note: text === note.text ? note : { ...note, text } };
}

const FOLLOWS_ON = /^(?:she|he|they|it|her|his|their|its|this|that|these|those|also|and|but|then)\b/i;

/** Words after which a full stop does not end a sentence. */
const ABBREVIATIONS = new Set(["dr", "mr", "mrs", "ms", "mx", "st", "prof", "jr", "sr", "vs", "etc", "approx", "dept", "inc", "ltd", "mt", "fr", "rev"]);

/** Splits at the end of a sentence (a capital follows) or a semicolon; never after an abbreviation, an initial or "e.g.". */
function sentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (const m of text.matchAll(/[.!?](\s+)(?=\p{Lu})|\s*;\s*/gu)) {
    const at = m.index ?? 0;
    if (m[0].trim() !== ";") {
      const before = text.slice(start, at).split(/\s+/).pop() ?? "";
      const word = before.replace(/^[("']+/, "").toLowerCase();
      if (m[0][0] === "." && (ABBREVIATIONS.has(word) || /^\p{L}$/u.test(word) || /^(?:\p{L}\.)+\p{L}$/u.test(word))) continue;
      out.push(text.slice(start, at + 1));
    } else out.push(text.slice(start, at));
    start = at + m[0].length;
  }
  out.push(text.slice(start));
  return out.map((p) => p.trim()).filter(Boolean);
}

/**
 * One fact to a note. A note of several sentences (or clauses joined with a semicolon) is split; a later part
 * that leans on the one before ("She studies in Toronto.") would be a fact with no subject, so it is left out.
 */
function oneFact(note: DraftNote): { parts: DraftNote[]; left: number } {
  const pieces = sentences(note.text);
  // A piece of fewer than three words is a fragment, not a fact: the note stays whole.
  if (pieces.length <= 1 || pieces.some((p) => p.split(/\s+/).length < 3)) return { parts: [note], left: 0 };
  const alone = pieces.filter((p, i) => i === 0 || !FOLLOWS_ON.test(p));
  const parts = alone.map((text, i): DraftNote => {
    const { name, ...rest } = note;
    return { ...rest, ...(i === 0 && name ? { name } : {}), text: /[.!?]$/.test(text) ? text : `${text}.` };
  });
  return { parts, left: pieces.length - alone.length };
}

/**
 * The notes that pass, changed where they must be, and how many were left out. `file` is the document's file
 * name, used only to say "your letter" or "your form" in a note. `date` is the document's own date, or null.
 */
export function checkDocumentNotes(notes: DraftNote[], doc: string, today: Date = new Date(), file?: string): { notes: DraftNote[]; dropped: number; date: Date | null } {
  const date = documentDate(doc, today);
  const kept: DraftNote[] = [];
  let dropped = 0;
  for (const n of notes) {
    const { parts, left } = oneFact(n);
    dropped += left;
    for (const part of parts) {
      const r = checkOne(part, doc, date, today, file);
      if (r.ok) kept.push(r.note);
      else dropped++;
    }
  }
  return { notes: kept, dropped, date };
}

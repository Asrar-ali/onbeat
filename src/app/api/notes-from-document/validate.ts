import type { DraftNote } from "@/lib/profiles/notes";
import { ALLERGENS, BODY_PARTS, DOSE, doseClaims, doseSupported, healthTerm } from "@/lib/suggest/health-terms";
import { normalize, tokenize } from "@/lib/text";

/**
 * Checks on the notes a model wrote from a document, before the person sees them (UX-19). A medicine
 * note is never the model's words: it becomes the one document line that gives its dose and how
 * often, quoted word for word with where it is from, or it is left out (round 5). A time relative to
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

/**
 * How often a medicine is taken, as whole phrases ("once a day", "every 4 hours"). When in the day
 * ("with breakfast") is not how often.
 */
const FREQUENCY =
  /\b(?:(?:once|twice|three times|four times|1 time|2 times|3 times|4 times)(?: (?:a|per|each) (?:day|week|night|month)| daily| weekly| nightly)?|daily|nightly|hourly|weekly|every (?:other )?(?:\d+ |one |two |three |four |six |eight |twelve )?(?:hours?|days?|nights?|weeks?|morning|evening|night|day)|(?:a|per) (?:day|week)|as needed|when needed)\b/gi;
const frequencies = (text: string) => [...normalize(text).matchAll(FREQUENCY)].map((m) => m[0]);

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
 * Words on a document line (or above it in its section) that say a medicine is not to be taken as
 * that line says, now: stopped, held, avoided, changed, an old dose, an allergy, a finished course.
 */
const NOT_CURRENT =
  /\b(?:stop|stops|stopped|stopping|discontinu\w*|ceas\w*|suspend\w*|paus\w*|hold|holding|held|omit\w*|avoid\w*|not|don't|dont|no longer|previous|previously|old|was|were|chang\w*|increas\w*|reduc\w*|switch\w*|allerg\w*|finished|cancel\w*)\b|→|->|\bfrom\b.*\bto\b/i;
/** A dose range ("81-162 mg", "1 to 2") or a count of doses ("2 x 81 mg"). */
const RANGE = /\d\s*(?:[-–]|to)\s*\d|\d\s*[x×]\s*\d/i;

const namesOn = (line: string) => new Set([...line.matchAll(/[\p{L}][\p{L}\d-]*/gu)].flatMap((m) => medicineTerm(m[0]) ?? []));
const blank = (line: string) => !/[\p{L}\d]/u.test(line);
/** A section heading: no medicine, no dose, and a colon, all capitals, or a few words with no full stop. */
const heading = (line: string) => {
  const t = line.trim();
  if (blank(t) || namesOn(t).size || doseClaims(t).length) return false;
  return t.endsWith(":") || !/\p{Ll}/u.test(t) || (t.split(/\s+/).length <= 4 && !/[.!?]$/.test(t));
};

/**
 * True when nothing near line `i` says its medicine is not current: no line of text above it in its
 * section (up to and including its heading), and no line of text below it before the next heading or
 * blank line ("Please stop the above."), says so. Other medicines' lines are passed over.
 */
function sectionCurrent(lines: string[], i: number): boolean {
  for (let j = i - 1; j >= 0; j--) {
    const l = lines[j];
    if (!l.trim()) break;
    if (blank(l) || namesOn(l).size) continue;
    if (NOT_CURRENT.test(l)) return false;
    if (heading(l)) break;
  }
  for (let j = i + 1; j < lines.length; j++) {
    const l = lines[j];
    if (!l.trim()) break;
    if (blank(l) || namesOn(l).size) continue;
    if (heading(l) && (l.trim().endsWith(":") || !/\p{Ll}/u.test(l))) break;
    if (NOT_CURRENT.test(l)) return false;
  }
  return true;
}

/** The how-often phrase that starts `text` once spaces and punctuation are skipped, if any. */
function oftenAt(text: string): string | undefined {
  const rest = normalize(text).replace(/^[\s,:;()|\-–]*/, "");
  const m = new RegExp(FREQUENCY.source, "i").exec(rest);
  return m && m.index === 0 ? m[0] : undefined;
}

/** The how-often phrase that ends `text` once spaces and punctuation are skipped, if any. */
function oftenBefore(text: string): string | undefined {
  const rest = normalize(text).replace(/[\s,:;()|\-–]*$/, "");
  return [...rest.matchAll(FREQUENCY)].find((m) => m.index! + m[0].length === rest.length)?.[0];
}

/** True when the line gives this dose with this how-often right next to it (after it, or just before it). */
function doseWithOften(line: string, dose: string, often: string): boolean {
  return [...line.matchAll(DOSE)].some((m) => {
    if (!doseSupported(dose, m[0])) return false;
    return oftenAt(line.slice(m.index! + m[0].length)) === often || oftenBefore(line.slice(0, m.index!)) === often;
  });
}

/**
 * The one document line a medicine note can quote, word for word, or null. The line names that
 * medicine and no other, gives one dose, the note's dose with the note's how-often next to it, no
 * range and nothing that says it is not current; nothing in its section says so either, and no other
 * line naming that medicine does. Two different lines that would do are one too many.
 */
function medicineLine(doc: string, medicine: string, dose: string, often: string): string | null {
  const want = medicineTerm(medicine);
  if (!want) return null;
  const lines = doc.split(/\r?\n/);
  const naming = lines.map((l, i) => ({ l, i })).filter(({ l }) => namesOn(l).has(want));
  if (naming.some(({ l }) => NOT_CURRENT.test(l))) return null;
  const fits = naming.filter(
    ({ l, i }) => namesOn(l).size === 1 && doseClaims(l).length === 1 && !RANGE.test(l) && doseWithOften(l, dose, often) && sectionCurrent(lines, i),
  );
  const texts = new Set(fits.map(({ l }) => l.trim()));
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

  const medicines = medicinesIn(text);
  // One note per medicine (the prompt asks for that): a note naming two can swap their doses unseen.
  if (new Set(medicines.map((m) => medicineTerm(m))).size > 1) return { ok: false };
  if (medicines.length && !/allerg/i.test(text)) {
    // A medicine note is never the model's words: it is the one document line that gives the note's
    // dose and how often, quoted as it is, or nothing.
    const doses = doseClaims(text);
    const often = frequencies(text);
    if (doses.length !== 1 || often.length !== 1) return { ok: false };
    const line = medicineLine(doc, medicines[0], doses[0], often[0]);
    if (!line) return { ok: false };
    return { ok: true, note: { ...note, text: `From ${sourceName(file)}: '${line}'` } };
  }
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

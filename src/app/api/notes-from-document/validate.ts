import type { DraftNote } from "@/lib/profiles/notes";
import { ALLERGENS, BODY_PARTS, DOSE, doseClaims, doseSupported, healthTerm } from "@/lib/suggest/health-terms";
import { claimSupported } from "@/lib/suggest/validate";
import { normalize, tokenize } from "@/lib/text";

/**
 * Checks on the notes a model wrote from a document, before the person sees them (UX-19). A medicine
 * note keeps its dose and how often, both as the document gives them, and says it is what the
 * document said on its date, not a fact about today. A time relative to the document ("in two
 * weeks") becomes a date. A note that fails is left out and counted, never shown half right.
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
const DATED = /^\s*on \d{1,2} \w+ \d{4}\b|\bsaid:/i;
const FIRST_PERSON_MEDICINE = /^\s*(?:i take|i'm on|i am on|i use|i have to take|my medicines? (?:is|are))\s+/i;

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

/** Words that say a medicine is not one to take now: it was stopped, held, changed, or is an old dose. */
const NOT_CURRENT = /\b(?:stop|stops|stopped|stopping|was|previously|discontinue|discontinued|discontinuing|hold|holding|held|changed from)\b/i;
const SENTENCE_END = /\.(?=\s|$)|[;!?]/g;

/**
 * Where the document names one medicine. `own` runs from the name to the next medicine named or the
 * end of its sentence, on its line: a dose or how-often there is that medicine's. When it gives no
 * dose (a name on one line, its dose on the next), the next line is joined, up to the next medicine
 * named there or the end of its sentence: for that medicine only. `context` is `own` plus what comes
 * before the name in its sentence ("Stop aspirin"), for the words that say it is not current.
 */
function aboutMedicine(doc: string, medicine: string): { own: string; context: string }[] {
  const want = medicineTerm(medicine);
  const lines = doc.split(/\n+/);
  const namesOn = (line: string) => [...line.matchAll(/[\p{L}][\p{L}\d-]*/gu)].filter((m) => !!medicineTerm(m[0]));
  const ends = (line: string) => [...line.matchAll(SENTENCE_END)].map((m) => m.index! + 1);
  const out: { own: string; context: string }[] = [];
  lines.forEach((line, n) => {
    const names = namesOn(line);
    names.forEach((m, k) => {
      if (medicineTerm(m[0]) !== want) return;
      const start = m.index!;
      const sentenceStart = Math.max(0, ...ends(line).filter((e) => e <= start));
      const stop = Math.min(line.length, ...ends(line).filter((e) => e > start), names[k + 1]?.index ?? line.length);
      let own = line.slice(start, stop);
      const next = lines[n + 1];
      if (!doseClaims(own).length && next !== undefined && stop === line.length) {
        own += ` ${next.slice(0, Math.min(next.length, ...ends(next), namesOn(next)[0]?.index ?? next.length))}`;
      }
      out.push({ own, context: `${line.slice(sentenceStart, start)}${own}` });
    });
  });
  return out;
}

/** The how-often phrase that starts `text` once spaces and punctuation are skipped, if any. */
function oftenAt(text: string): string | undefined {
  const rest = normalize(text).replace(/^[\s,:;()\-–]*/, "");
  const m = new RegExp(FREQUENCY.source, "i").exec(rest);
  return m && m.index === 0 ? m[0] : undefined;
}

/** The how-often phrase that ends `text` once spaces and punctuation are skipped, if any. */
function oftenBefore(text: string): string | undefined {
  const rest = normalize(text).replace(/[\s,:;()\-–]*$/, "");
  return [...rest.matchAll(FREQUENCY)].find((m) => m.index! + m[0].length === rest.length)?.[0];
}

/** True when the stretch gives this dose with this how-often right next to it (after it, or just before it). */
function doseWithOften(stretch: string, dose: string, often: string): boolean {
  return [...stretch.matchAll(DOSE)].some((m) => {
    if (!doseSupported(dose, m[0])) return false;
    return oftenAt(stretch.slice(m.index! + m[0].length)) === often || oftenBefore(stretch.slice(0, m.index!)) === often;
  });
}

type Checked = { ok: true; note: DraftNote } | { ok: false };

function checkOne(note: DraftNote, doc: string, date: Date | null): Checked {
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
    if (!medicines.every((m) => claimSupported(m, doc))) return { ok: false };
    // One dose and one how-often, exactly as the document gives them next to each other for that
    // medicine (not another medicine's on the same line; "daily" is not "twice daily"), and nowhere
    // does the document say that medicine was stopped, held or changed.
    const about = aboutMedicine(doc, medicines[0]);
    const doses = doseClaims(text);
    const often = frequencies(text);
    if (!about.length || doses.length !== 1 || often.length !== 1) return { ok: false };
    if (about.some((a) => NOT_CURRENT.test(a.context))) return { ok: false };
    if (!about.some((a) => doseWithOften(a.own, doses[0], often[0]))) return { ok: false };
    // Not the person's own current fact: what the document said, and when.
    if (!DATED.test(text)) {
      const what = text.replace(FIRST_PERSON_MEDICINE, "").replace(/[.\s]+$/, "");
      text = `${date ? `On ${dayText(date)} the document said` : "The document said"}: ${what}. Check with the pharmacist.`;
    }
  }
  return { ok: true, note: text === note.text ? note : { ...note, text } };
}

/** The notes that pass, changed where they must be, and how many were left out. */
export function checkDocumentNotes(notes: DraftNote[], doc: string, today: Date = new Date()): { notes: DraftNote[]; dropped: number } {
  const date = documentDate(doc, today);
  const kept: DraftNote[] = [];
  for (const n of notes) {
    const r = checkOne(n, doc, date);
    if (r.ok) kept.push(r.note);
  }
  return { notes: kept, dropped: notes.length - kept.length };
}

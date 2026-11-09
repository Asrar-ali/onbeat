import { meaningGuard, negationWord } from "@/harness/keywords/meaning-guard";
import { normalize, tokenize } from "@/lib/text";
import { claimSupported, extractClaims } from "@/lib/suggest/validate";
import { checkSpoken } from "./hooks";
import type { ReviewLine } from "./lines";

export { addedReason, SOURCE_LABEL, tickedByDefault, type LineSource, type ReviewLine } from "./lines";

/** What backs a line: what the person typed, their notes, and the other person's latest line. */
export interface GroundSources {
  userTexts: string[];
  notes: { id: string; text: string }[];
  partnerSaid?: string;
}

/**
 * Symptoms, conditions and states of health, by family. They are not names or numbers, so the reply
 * checks let them through, yet "arm pain" for "arm worse" puts a symptom in the person's mouth. Any
 * word of a family backs the others ("hurts" backs "hurting"); "painting" is no symptom.
 */
const SYMPTOMS: [string, RegExp][] = [
  ["pain", /^(?:pains?|painful|hurt|hurts|hurting|aches?|aching|achy|sore|soreness)$/],
  ["stiff", /^(?:stiff|stiffer|stiffness|spastic|spasticity|spasms?|cramps?|cramping)$/],
  ["swelling", /^(?:swollen|swelling|swells?)$/],
  ["numb", /^(?:numb|numbness|tingl\w*)$/],
  ["dizzy", /^(?:dizzy|dizziness|faint\w*|light-headed)$/],
  ["sick", /^(?:nause\w*|vomit\w*|fevers?|feverish|infect\w*|rash\w*|itch\w*|coughs?|coughing)$/],
  ["headache", /^(?:headaches?|migraines?)$/],
  ["seizure", /^(?:seizures?)$/],
  ["stroke", /^(?:strokes?|clots?)$/],
  ["fall", /^(?:fell|falls?|fallen|falling)$/],
  ["tired", /^(?:tired|tiredness|fatigue\w*|exhaust\w*)$/],
  ["weak", /^(?:weak|weaker|weakness)$/],
  ["bleeding", /^(?:bleed\w*|bruis\w*)$/],
  ["breathing", /^(?:breathless\w*|wheez\w*)$/],
  ["sleep", /^(?:insomnia|sleepless\w*)$/],
  ["mood", /^(?:depress\w*|anxious|anxiety|panic\w*)$/],
  ["diagnosis", /^(?:diagnos\w*|symptoms?|conditions?)$/],
  ["injury", /^(?:injur\w*|sprain\w*|fractur\w*|tremors?)$/],
];

/** The symptom family a word belongs to, if any. */
export function symptomOf(word: string): string | undefined {
  const w = normalize(word).replace(/'s$/, "");
  return SYMPTOMS.find(([, re]) => re.test(w))?.[0];
}

// ---------------------------------------------------------------------------------------------------
// The token sequence. "You said this" means the line's sequence equals one the person typed. The only
// differences allowed: case; contractions written out (with or without the apostrophe); a, an, the;
// am/is/are as one word; number words as digits; punctuation, except "?". Everything else is kept, in
// its place: content words, numbers, negations, modals, tense, question words, quantifiers, and/or/but,
// and I/me/my/mine and you/your (the person's first person stays first person, in the same place).
// ---------------------------------------------------------------------------------------------------

const EXPAND: Record<string, string[]> = {
  "can't": ["can", "not"], cant: ["can", "not"], cannot: ["can", "not"],
  "won't": ["will", "not"], wont: ["will", "not"], "shan't": ["shall", "not"], shant: ["shall", "not"],
  "ain't": ["is", "not"], aint: ["is", "not"], "let's": ["let", "us"],
  im: ["i", "am"], ive: ["i", "have"], youre: ["you", "are"], youve: ["you", "have"], youll: ["you", "will"],
  theyre: ["they", "are"], theyve: ["they", "have"], theyll: ["they", "will"], weve: ["we", "have"],
  hes: ["he", "is"], shes: ["she", "is"], thats: ["that", "is"], whats: ["what", "is"], theres: ["there", "is"],
  wheres: ["where", "is"], whos: ["who", "is"], hows: ["how", "is"],
};
const NT_FREE = /^(is|are|was|were|do|does|did|have|has|had|could|would|should|must|need|might)nt$/;
const ENDINGS: Record<string, string> = { ll: "will", ve: "have", d: "would", re: "are", s: "is", m: "am" };

const UNITS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const ORDINALS = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth".split(" ");
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** One word as digits, if it is a number word: "two" is "2", "4th" stays, "third" is "3rd". */
function numberOf(word: string): string | undefined {
  const u = UNITS.indexOf(word);
  if (u >= 0) return String(u);
  const t = TENS.indexOf(word);
  if (t >= 2) return String(t * 10);
  const o = ORDINALS.indexOf(word);
  if (o >= 0) return ordinal(o + 1);
  return undefined;
}

/** The raw words of a text, "?" kept as a word of its own, numbers like 2.5 and 9:30 whole. */
const rawWords = (text: string) => normalize(text).match(/\d+(?:[.:,]\d+)*|[\p{L}\d]+(?:'[\p{L}]+)*|\?/gu) ?? [];

/** Contractions out, articles gone, am/is/are one word, numbers as digits. */
function sequence(text: string): string[] {
  const out: string[] = [];
  for (const raw of rawWords(text)) {
    const t = raw.replace(/^(\d+),(\d{3})$/, "$1$2");
    const unit = /^(\d+(?:\.\d+)?)([a-z]+)$/.exec(t);
    if (unit && !/^(st|nd|rd|th)$/.test(unit[2])) out.push(unit[1], unit[2]);
    else if (EXPAND[t]) out.push(...EXPAND[t]);
    else if (/n't$/.test(t)) out.push(t.slice(0, -3), "not");
    else if (NT_FREE.test(t)) out.push(t.slice(0, -2), "not");
    else if (/'(ll|ve|d|re|s|m)$/.test(t)) {
      const [, base, end] = /^(.*)'(ll|ve|d|re|s|m)$/.exec(t)!;
      out.push(base, ENDINGS[end]);
    } else out.push(t);
  }
  const seq: string[] = [];
  for (let i = 0; i < out.length; i++) {
    const w = out[i];
    if (w === "a" || w === "an" || w === "the") continue;
    if (w === "am" || w === "is" || w === "are") {
      seq.push("is");
      continue;
    }
    const n = numberOf(w);
    const next = out[i + 1] !== undefined ? numberOf(out[i + 1]) : undefined;
    // "twenty five" is 25.
    if (n && Number(n) >= 20 && Number(n) % 10 === 0 && next && /^\d$/.test(next)) {
      seq.push(String(Number(n) + Number(next)));
      i++;
    } else seq.push(n ?? w);
  }
  return seq;
}

const AUX = new Set("do does did is am are was were can could will would should shall may might must have has had".split(" "));
const SUBJECT = new Set("i you he she it we they my your his her our their this that there these those a an the".split(" "));
const WH = new Set("what why how when where who whom whose which".split(" "));

/** A question without its "?" ("do i need surgery") gets one, so it never equals a statement. */
function withQuestion(raw: string): string[] {
  const words = rawWords(raw);
  const seq = sequence(raw);
  if (!seq.length || seq.at(-1) === "?") return seq;
  const [first = "", second = ""] = words;
  const asks = WH.has(first) || (AUX.has(first) && SUBJECT.has(second));
  return asks ? [...seq, "?"] : seq;
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((w, i) => w === b[i]);

/** The line as one sequence: each of its sentences in turn, with all punctuation but "?" gone. */
const lineSequence = (text: string) => sentencesOf(text).flatMap((s) => withQuestion(s.join(" ")));

/** Sentences (at . ! ? ; and new lines, "?" kept), each in clauses (at commas). 2.5 and 1,000 are not split. */
function sentencesOf(text: string): string[][] {
  const safe = text.replace(/(\d)\.(\d)/g, "$1\u0001$2").replace(/(\d),(\d)/g, "$1\u0002$2");
  return safe
    .split(/(?<=\?)|[.!;\n]+/)
    .map((s) =>
      s
        .split(/,+/)
        .map((c) => c.replace(/\u0001/g, ".").replace(/\u0002/g, ",").trim())
        .filter((c) => rawWords(c).length > 0),
    )
    .filter((s) => s.length > 0);
}

/** Words that point back to something said before them: a clause holding one can't be lifted out alone. */
const BACK = new Set("he him his she her hers they them their theirs it its this that these those there".split(" "));
const SPEECH = new Set(
  "said says say saying asked asks ask asking told tells tell telling think thinks thought heard hears hear wrote writes replied replies answered answers goes went shouted yelled".split(" "),
);
const QUOTE = /["“”]|(?:^|\s)'|'(?:\s|$)/;

/** A short clause that only says who spoke ("my wife said", "said the doctor"): what is next to it is theirs, not the person's. */
const speechTag = (clause: string) => {
  const seq = sequence(clause);
  return seq.some((w) => SPEECH.has(w)) && (seq.length <= 4 || SPEECH.has(seq.at(-1)!));
};

interface Candidate {
  seq: string[];
  turn: number;
  /** Where it ends in the turn: clause k of sentence s. */
  at: [number, number];
}

/**
 * Everything one turn could be restated as: each clause that can stand alone, each whole sentence,
 * and the whole turn. A clause can't stand alone when it is quoted, sits next to a "she said", or is
 * not first in its sentence and points back ("he said it is not broken").
 */
function candidates(text: string, turn: number): Candidate[] {
  const sentences = sentencesOf(text);
  const out: Candidate[] = [];
  sentences.forEach((clauses, s) => {
    clauses.forEach((clause, k) => {
      if (clauses.length > 1) {
        if (QUOTE.test(clause)) return;
        if ((k > 0 && speechTag(clauses[k - 1])) || (k + 1 < clauses.length && speechTag(clauses[k + 1]))) return;
        if (k > 0 && sequence(clause).some((w) => BACK.has(w))) return;
      }
      out.push({ seq: withQuestion(clause), turn, at: [s, k] });
    });
    if (clauses.length > 1) out.push({ seq: withQuestion(clauses.join(" ")), turn, at: [s, clauses.length - 1] });
  });
  if (sentences.length > 1) out.push({ seq: lineSequence(text), turn, at: [sentences.length - 1, sentences.at(-1)!.length - 1] });
  return out;
}

/** Words that are not content: pronouns, to be/do/have, modals, negations, joining words, small prepositions. */
const FUNCTION = new Set(
  (
    "i me my mine myself you your yours yourself we us our he him his she her hers it its they them their this that these those there " +
    "is be been being was were do does did done have has had having will would can could should shall must may might " +
    "not no never nor and or but so if then than because to of in on at by for with from about into over up out as off " +
    "yes yeah ok okay please thanks thank hi hello hey oh um uh well ?"
  ).split(" "),
);
const contentOf = (seq: string[]) => seq.filter((w) => !FUNCTION.has(w) && !negationWord(w));

/** A turn or clause that takes back what came before it. */
const RETRACT_START = /^(?:no|nope|nah|not|wrong|actually|sorry|wait|i mean|i meant|ignore|scratch|forget|correction|cancel)\b/;
const RETRACT_ANY = /\b(?:actually|not true|(?:that is|that's|thats|it's|it is|i was) wrong|ignore that|scratch that|forget that|i mean|i meant|my mistake|correction)\b/;
const retracts = (text: string) => {
  const t = normalize(text).replace(/[^\p{L}\d' ]+/gu, " ").replace(/\s+/g, " ").trim();
  return RETRACT_START.test(t) || RETRACT_ANY.test(t);
};

/**
 * True when the line is the person's: its sequence equals a clause, sentence or turn they typed (the
 * latest such), no clause after it in that turn takes it back, and no later turn takes it back or
 * says anything about one of its content words.
 */
function personSaid(line: string, userTexts: string[]): boolean {
  const seq = lineSequence(line);
  if (!seq.length) return false;
  const match = userTexts
    .flatMap((t, i) => candidates(t, i))
    .filter((c) => same(c.seq, seq))
    .at(-1);
  if (!match) return false;
  const [s, k] = match.at;
  const after = sentencesOf(userTexts[match.turn]).flatMap((clauses, si) => clauses.filter((_, ki) => si > s || (si === s && ki > k)));
  if (after.some(retracts)) return false;
  const mine = new Set(contentOf(seq));
  return !userTexts.slice(match.turn + 1).some((t) => retracts(t) || contentOf(sequence(t)).some((w) => mine.has(w)));
}

// ---------------------------------------------------------------------------------------------------
// The reason an added line is added (for the card and to refuse a place name in a reminder).
// ---------------------------------------------------------------------------------------------------

const MODALS = new Set("can could should must would will may might shall".split(" "));
const TENSE = new Set("was were did had used been".split(" "));
const QUANT = new Set("too many much only just almost all some few every each always sometimes usually often rarely still yet more less most least very really".split(" "));
const COMPARE = new Set("better worse than before after".split(" "));
const JOIN = new Set("and or but".split(" "));

/** The words of a sequence that change what it says without being what it is about. */
const meaningWords = (seq: string[]) =>
  seq.filter((w) => !negationWord(w) && (MODALS.has(w) || TENSE.has(w) || QUANT.has(w) || COMPARE.has(w) || JOIN.has(w) || WH.has(w) || w === "?" || /^\d/.test(w) || /^\p{L}{3,}ed$/u.test(w)));
const negations = (seq: string[]) => seq.map((w) => negationWord(w)).filter((w): w is string => !!w);

/**
 * Why a line is not what the person said, when the reason is a word that changes meaning: a "no" or
 * "not" added or dropped, or a modal, tense, number, question, quantifier or joining word changed, or
 * the content words in another order. Judged against the clause sharing most content words with the
 * line (the latest on a tie), on the same sequences as "You said this". Null when no clause shares a
 * word, or none of those changed.
 */
export function meaningChange(text: string, sources: string[]): "no or not" | "dropped no" | "changed" | null {
  const line = lineSequence(text);
  const mine = new Set(contentOf(line));
  let best: { seq: string[]; shared: number; extra: number } | undefined;
  for (const [i, src] of sources.entries()) {
    for (const c of candidates(src, i)) {
      if (same(c.seq, line)) return null;
      const theirs = new Set(contentOf(c.seq));
      const shared = [...theirs].filter((w) => mine.has(w)).length;
      const extra = theirs.size - shared;
      // Most content words shared; on a tie the one with fewest words of its own (the clause, not its
      // whole sentence); then the latest.
      if (shared > 0 && (!best || shared > best.shared || (shared === best.shared && extra <= best.extra))) best = { seq: c.seq, shared, extra };
    }
  }
  if (!best) return null;
  const [mineNeg, theirNeg] = [negations(line), negations(best.seq)];
  if (mineNeg.some((w) => mineNeg.filter((x) => x === w).length > theirNeg.filter((x) => x === w).length)) return "no or not";
  if (theirNeg.some((w) => theirNeg.filter((x) => x === w).length > mineNeg.filter((x) => x === w).length)) return "dropped no";
  if (!same(meaningWords(line), meaningWords(best.seq))) return "changed";
  const theirs = new Set(contentOf(best.seq));
  const order = (seq: string[]) => [...new Set(contentOf(seq).filter((w) => mine.has(w) && theirs.has(w)))];
  if (!same(order(line), order(best.seq))) return "changed";
  return null;
}

/**
 * The first fact the line adds that the person's words and notes do not back: a symptom, a negation,
 * number, name, health word or date (meaningGuard and the reply guard), or a change of meaning against
 * the clause it was built from. Null when it adds none. A null does not make a line the person's:
 * only groundLine's verbatim match does that.
 */
export function addedFact(text: string, src: GroundSources): string | null {
  const notes = src.notes.map((n) => n.text);
  const families = new Set([...src.userTexts, ...notes].flatMap((t) => tokenize(t)).flatMap((w) => symptomOf(w) ?? []));
  for (const w of tokenize(text)) {
    const symptom = symptomOf(w);
    if (symptom && !families.has(symptom)) return w;
  }
  const guard = meaningGuard(text, src.userTexts, notes);
  if (!guard.ok) {
    if (guard.reason === "negation") return "no or not";
    const source = [...src.userTexts, ...notes].join("\n");
    return extractClaims(text).find((c) => !claimSupported(c, source)) ?? guard.reason ?? "a detail";
  }
  const turned = meaningChange(text, [...notes, ...src.userTexts]);
  if (turned) return turned;
  const spoken = checkSpoken(text, { notes: src.notes, userTexts: src.userTexts, partnerSaid: src.partnerSaid ?? "" });
  if (!spoken.ok) return /says "([^"]+)"/.exec(spoken.reason)?.[1] ?? "a health detail";
  return null;
}

/**
 * Where one line comes from, for the approval card: see LineSource. "You said this" only when the
 * line, as a token sequence, equals a clause the person typed (see `sequence` for the few differences
 * allowed), and nothing they typed after it takes it back or touches its content words. Everything
 * else is added, and unticked; "From your notes" when the notes give the content words the person didn't.
 */
export function groundLine(text: string, src: GroundSources): ReviewLine {
  if (personSaid(text, src.userTexts)) return { text, source: "you" };
  const detail = addedFact(text, src);
  if (detail) return { text, source: "added", detail };
  const words = contentOf(lineSequence(text));
  const own = new Set(src.userTexts.flatMap((t) => contentOf(sequence(t))));
  const known = new Set([...src.userTexts, ...src.notes.map((n) => n.text)].flatMap((t) => contentOf(sequence(t))));
  if (words.length && words.some((w) => !own.has(w)) && words.every((w) => known.has(w))) return { text, source: "notes" };
  return { text, source: "added" };
}

const NEGATION_OR_MODAL = (seq: string[]) => seq.some((w) => !!negationWord(w) || MODALS.has(w) || w === "?") || /\b(?:have|has|had|need|needs|ought) to\b/.test(seq.join(" "));

/**
 * A title is a label, not a sentence: it is the person's if its sequence is an unbroken run of one
 * clause they typed, and that clause has no negation, modal or question ("Physio tomorrow" from
 * "physio tomorrow arm worse night"; nothing from "physio not tomorrow").
 */
export function titleFromPerson(title: string, userTexts: string[]): boolean {
  const want = sequence(title).filter((w) => w !== "?");
  if (!want.length) return false;
  return userTexts.some((t) =>
    sentencesOf(t).some((clauses) =>
      clauses.some((clause) => {
        const have = withQuestion(clause);
        if (NEGATION_OR_MODAL(have)) return false;
        for (let i = 0; i + want.length <= have.length; i++) if (same(have.slice(i, i + want.length), want)) return true;
        return false;
      }),
    ),
  );
}

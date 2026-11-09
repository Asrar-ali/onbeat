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

/**
 * Words that say nothing of their own once contractions are expanded: articles, the first person
 * (my, me and I are one person, so "arm worse" and "My arm is worse" match), the verbs to be, have
 * and do, plain modals, courtesy words. Third persons ("my son") and "you" are words of substance.
 * Words that change meaning (just, if, might, may, was) are not filler: they are counted below.
 */
const FILLER = new Set(
  (
    "i me my mine myself it its this that these those the a an and or so then " +
    "to of in on at by for with from about into over up out as is am are be been being do does did done " +
    "have has having will would can could should shall must very please thanks thank " +
    "hi hello hey ok okay yes yeah sure feel feels feeling felt get gets got getting there here " +
    "also too some any let us now like actually well oh um uh"
  ).split(" "),
);

/**
 * Words that change what a sentence says without being its subject: negations (the meaning guard's
 * own list), limiters, hedges, conditions, modals of doubt and the past. A line is the person's only
 * if it has exactly as many of each as the clause they typed.
 */
const MEANING = new Set(
  "unable rarely seldom hardly barely stopped without less fewer only just almost mostly nearly really slightly bit if unless maybe might may think probably perhaps past usedto nolonger".split(" "),
);

/** One form for "nights" and "night", "hurting" and "hurts", "stiffness" and "stiff". */
function stem(word: string): string {
  let w = normalize(word).replace(/'s$/, "");
  for (const end of ["ness", "ing", "ed", "es", "s", "ly"]) {
    if (w.length - end.length >= 3 && w.endsWith(end)) {
      w = w.slice(0, -end.length);
      break;
    }
  }
  return w;
}

/** The symptom family a word belongs to, if any. */
export function symptomOf(word: string): string | undefined {
  const w = normalize(word).replace(/'s$/, "");
  return SYMPTOMS.find(([, re]) => re.test(w))?.[0];
}


const EXPAND: Record<string, string[]> = {
  "can't": ["can", "not"], cant: ["can", "not"], cannot: ["can", "not"], "won't": ["will", "not"], wont: ["will", "not"],
  "ain't": ["is", "not"], aint: ["is", "not"], "i'm": ["i", "am"], im: ["i", "am"], "let's": ["let", "us"],
};
const NT_FREE = /^(is|are|was|were|do|does|did|have|has|had|could|would|should|must)nt$/;

/**
 * The words of a text with every contraction written out ("isn't" and "isnt" are "is not", "I'll" is
 * "I will"), "was"/"were"/"used to" marked as the past, and "no longer", "a bit" kept as one word.
 */
function words(text: string): string[] {
  const out: string[] = [];
  for (const t of tokenize(text)) {
    const fixed = EXPAND[t];
    if (fixed) out.push(...fixed);
    else if (/n't$/.test(t)) out.push(t.slice(0, -3), "not");
    else if (NT_FREE.test(t)) out.push(t.slice(0, -2), "not");
    else if (/'(ll|ve|d|re|s)$/.test(t)) {
      const [, base, end] = /^(.*)'(ll|ve|d|re|s)$/.exec(t)!;
      out.push(base, { ll: "will", ve: "have", d: "would", re: "are", s: "is" }[end]!);
    } else out.push(t);
  }
  const joined: string[] = [];
  for (let i = 0; i < out.length; i++) {
    const [w, next] = [out[i], out[i + 1]];
    const pair = w === "no" && next === "longer" ? "nolonger" : w === "used" && next === "to" ? "usedto" : w === "a" && next === "bit" ? "bit" : null;
    if (pair) {
      joined.push(pair);
      i++;
    } else joined.push(w === "was" || w === "were" ? "past" : w);
  }
  return joined;
}

/** The meaning words of a text, counted: every form of not is "not". */
function meaningCount(text: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const w of words(text)) {
    const m = negationWord(w) ?? (MEANING.has(w) ? w : null);
    if (m) out.set(m, (out.get(m) ?? 0) + 1);
  }
  return out;
}

const sameCount = (a: Map<string, number>, b: Map<string, number>) => a.size === b.size && [...a].every(([k, n]) => b.get(k) === n);

/** Words of substance, stemmed: not filler, not a meaning word, not a number. */
const content = (text: string) => words(text).filter((w) => !FILLER.has(w) && !negationWord(w) && !MEANING.has(w) && !/^\d/.test(w)).map(stem);

/** A turn or note in clauses: split at , ; . ! ? and at "but" only ("and" and "or" keep a clause whole). */
const clausesOf = (text: string) =>
  text
    .split(/[,;.!?\n]+|\bbut\b/i)
    .map((c) => c.trim())
    .filter(Boolean);

/** "A worse than B" is not "B worse than A": the words of substance come in the same order. */
function sameOrder(line: string, clause: string): boolean {
  if (!/\bthan\b/i.test(line) && !/\bthan\b/i.test(clause)) return true;
  const a = content(line);
  const b = content(clause);
  return a.length === b.length && a.every((w, i) => w === b[i]);
}

/** Says the same thing: the same words of substance both ways, the same meaning words counted, comparisons the same way round. */
function sameThing(line: string, clause: string): boolean {
  const a = new Set(content(line));
  const b = new Set(content(clause));
  const both = a.size === b.size && [...a].every((w) => b.has(w));
  // With no word of substance ("Yes."), every word must match, both ways.
  const all = (x: string, y: string) => words(x).every((w) => words(y).includes(w));
  const bare = a.size > 0 || (all(line, clause) && all(clause, line));
  return both && bare && sameCount(meaningCount(line), meaningCount(clause)) && sameOrder(line, clause);
}

interface Clause {
  text: string;
  /** Which turn it is from: a later turn corrects an earlier one. */
  turn: number;
}

const allClauses = (sources: string[]): Clause[] => sources.flatMap((src, turn) => clausesOf(src).map((text) => ({ text, turn })));

/**
 * The latest clause that says the same thing as the line, unless a later turn says something else
 * about the same words (a correction: "actually arm not worse"). Undefined when there is none.
 */
function sameClause(line: string, sources: string[]): Clause | undefined {
  const clauses = allClauses(sources);
  const match = clauses.filter((c) => sameThing(line, c.text)).at(-1);
  if (!match) return undefined;
  const mine = new Set(content(line));
  const corrected = clauses.some((c) => c.turn > match.turn && content(c.text).some((w) => mine.has(w)) && !sameCount(meaningCount(c.text), meaningCount(line)));
  return corrected ? undefined : match;
}

/**
 * Why a line is not what the person said, when the reason is a meaning word: a "no" or "not" added
 * or dropped, or a limiter, hedge, condition or the past changed, against the clause sharing most
 * words with it (the latest on a tie). Null when no clause shares a word, or none of those changed.
 */
export function meaningChange(text: string, sources: string[]): "no or not" | "dropped no" | "changed" | null {
  const mine = new Set(content(text));
  let best: { clause: Clause; shared: number } | undefined;
  for (const c of allClauses(sources)) {
    const shared = new Set(content(c.text).filter((w) => mine.has(w))).size;
    if (shared > 0 && shared >= (best?.shared ?? 0)) best = { clause: c, shared };
  }
  if (!best) return null;
  const line = meaningCount(text);
  const theirs = meaningCount(best.clause.text);
  const negs = (m: Map<string, number>) => [...m].filter(([w]) => negationWord(w) || w === "nolonger");
  if (negs(line).some(([w, n]) => (theirs.get(w) ?? 0) < n)) return "no or not";
  if (negs(theirs).some(([w, n]) => (line.get(w) ?? 0) < n)) return "dropped no";
  if (!sameCount(line, theirs) || !sameOrder(text, best.clause.text)) return "changed";
  return null;
}

/**
 * The first fact the line adds that the person's words and notes do not back: a symptom, a change of
 * meaning, or (from meaningGuard and the reply guard) a negation, number, name, health word or date.
 * Null when it adds none. Used to refuse a message or tag a line; it never rewrites one.
 */
export function addedFact(text: string, src: GroundSources): string | null {
  const notes = src.notes.map((n) => n.text);
  const families = new Set([...src.userTexts, ...notes].flatMap((t) => tokenize(t)).flatMap((w) => symptomOf(w) ?? []));
  for (const w of tokenize(text)) {
    const symptom = symptomOf(w);
    if (symptom && !families.has(symptom)) return w;
  }
  const turned = meaningChange(text, [...notes, ...src.userTexts]);
  if (turned) return turned;
  const guard = meaningGuard(text, src.userTexts, notes);
  if (!guard.ok) {
    if (guard.reason === "negation") return "no or not";
    const source = [...src.userTexts, ...notes].join("\n");
    return extractClaims(text).find((c) => !claimSupported(c, source)) ?? guard.reason ?? "a detail";
  }
  const spoken = checkSpoken(text, { notes: src.notes, userTexts: src.userTexts, partnerSaid: src.partnerSaid ?? "" });
  if (!spoken.ok) return /says "([^"]+)"/.exec(spoken.reason)?.[1] ?? "a health detail";
  return null;
}

/**
 * Where one line comes from, for the approval card: see LineSource. "You said this" only when the
 * line says the same thing as one clause the person typed, checked both ways: the same words of
 * substance (contractions written out, my/me/I one person, simple endings ignored), the same
 * negations, limiters, hedges, conditions and tense counted, comparisons the same way round, and no
 * later turn saying otherwise. Anything else is added, and unticked.
 */
export function groundLine(text: string, src: GroundSources): ReviewLine {
  const detail = addedFact(text, src);
  if (detail) return { text, source: "added", detail };
  if (sameClause(text, src.userTexts)) return { text, source: "you" };
  const words = content(text);
  const own = new Set(src.userTexts.flatMap(content));
  const known = new Set([...src.userTexts, ...src.notes.map((n) => n.text)].flatMap(content));
  if (words.length && words.some((w) => !own.has(w)) && words.every((w) => known.has(w))) return { text, source: "notes" };
  return { text, source: "added" };
}

/**
 * A title is a label, not a sentence: it is the person's if its words come, in order, from one thing
 * they typed ("Physio tomorrow" from "physio tomorrow arm worse night"). No meaning-word rule.
 */
export function titleFromPerson(title: string, userTexts: string[]): boolean {
  const want = words(title).map(stem);
  if (!want.length) return false;
  return userTexts.some((t) => {
    const have = words(t).map(stem);
    let i = 0;
    for (const w of have) if (w === want[i]) i++;
    return i === want.length;
  });
}

import { meaningGuard } from "@/harness/keywords/meaning-guard";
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

/** Words that carry no fact of their own, so a line may add them. Negation is judged by meaningGuard instead. */
const FILLER = new Set(
  (
    "i me my mine myself you your yours we our us it its it's this that these those the a an and or but so if then than " +
    "to of in on at by for with from about into over up out as is am are was were be been being do does did done " +
    "have has had having will would can could should shall may might must just very really quite please thanks thank " +
    "hi hello hey ok okay yes yeah sure feel feels feeling felt get gets got getting there here what when where who " +
    "how why which also too some any let lets let's now i'm i've i'll i'd you're you've we're it'll that's there's " +
    "not no don't doesn't didn't can't cannot won't isn't aren't wasn't weren't haven't hasn't never like"
  ).split(" "),
);

/** Words that turn a meaning around, as tokenize writes them. */
const NEGATIONS = new Set(
  "not no never none nothing nobody nowhere neither nor without cannot can't don't doesn't didn't isn't aren't wasn't weren't won't wouldn't shouldn't couldn't haven't hasn't hadn't mustn't ain't hardly barely nope".split(" "),
);
/** Skipped when finding what a "not" is about: "is not very worse" is about "worse". */
const SCOPE_SKIP = new Set("the a an my your his her their our its so very really too that this be been at all much any quite as is am are was were it i feel feels feeling have has had get got do does any more".split(" "));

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

const stems = (texts: string[]) => new Set(texts.flatMap((t) => tokenize(t)).map(stem));
const contentWords = (text: string) => tokenize(text).filter((w) => !FILLER.has(w) && !/^\d/.test(w));

/**
 * What each "not" or "no" in the text is about: the stem of the first word after it that says
 * something ("isn't worse" is about "worse", "not sure" about "sure"). "*" for a no about nothing ("No.").
 */
function negatedWords(text: string): Set<string> {
  const toks = tokenize(text);
  const out = new Set<string>();
  toks.forEach((t, i) => {
    if (!NEGATIONS.has(t)) return;
    for (let j = i + 1; j <= i + 4 && j < toks.length; j++) {
      if (NEGATIONS.has(toks[j])) break;
      if (SCOPE_SKIP.has(toks[j])) continue;
      out.add(stem(toks[j]));
      return;
    }
    out.add("*");
  });
  return out;
}

/** The person's line or note a proposed line was most likely built from: the one sharing most words. */
function closestSource(text: string, sources: string[]): string | undefined {
  const mine = new Set(tokenize(text).map(stem));
  let best: { text: string; shared: number } | undefined;
  for (const s of sources) {
    // Words of substance count most; with none shared, any shared word decides ("Not sure." from "not sure").
    const both = new Set(tokenize(s).map(stem).filter((w) => mine.has(w)));
    const shared = [...both].reduce((n, w) => n + (FILLER.has(w) ? 1 : 10), 0);
    if (shared > (best?.shared ?? 0)) best = { text: s, shared };
  }
  return best?.text;
}

/**
 * Whether the line keeps the meaning of what it was built from: every "not" in it is one the person
 * put on the same word, and every word the person put a "not" on keeps it. "arm not worse night" is
 * not "My arm is worse at night"; "not sure, arm worse night" is not "My arm is not worse at night".
 * Null when it matches; else what changed.
 */
export function polarityChange(text: string, sources: string[]): "no or not" | "dropped no" | null {
  const line = negatedWords(text);
  const from = closestSource(text, sources);
  const theirs = from ? negatedWords(from) : new Set<string>();
  for (const w of line) if (!theirs.has(w)) return "no or not";
  const words = new Set(tokenize(text).map(stem));
  for (const w of theirs) if (w !== "*" && words.has(w) && !line.has(w)) return "dropped no";
  return null;
}

/**
 * The first fact the line adds that the person's words and notes do not back: a symptom, or (from
 * meaningGuard and the reply guard) a negation, number, name, health word or date. Null when it adds none.
 * Used to refuse a message or tag a line; it never rewrites one.
 */
export function addedFact(text: string, src: GroundSources): string | null {
  const notes = src.notes.map((n) => n.text);
  const families = new Set([...src.userTexts, ...notes].flatMap((t) => tokenize(t)).flatMap((w) => symptomOf(w) ?? []));
  for (const w of tokenize(text)) {
    const symptom = symptomOf(w);
    if (symptom && !families.has(symptom)) return w;
  }
  const turned = polarityChange(text, [...src.userTexts, ...notes]);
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

/** Where one line comes from, for the approval card: see LineSource. */
export function groundLine(text: string, src: GroundSources): ReviewLine {
  const detail = addedFact(text, src);
  if (detail) return { text, source: "added", detail };
  const own = stems(src.userTexts);
  const content = contentWords(text);
  // A line with no word of substance ("Yes, I do.") is the person's only if they typed every word of it.
  if (!content.length) {
    const words = tokenize(text);
    return words.length && words.every((w) => own.has(stem(w))) ? { text, source: "you" } : { text, source: "added" };
  }
  const missing = content.filter((w) => !own.has(stem(w)));
  if (!missing.length) return { text, source: "you" };
  const notes = stems(src.notes.map((n) => n.text));
  if (missing.every((w) => notes.has(stem(w)))) return { text, source: "notes" };
  return { text, source: "added" };
}

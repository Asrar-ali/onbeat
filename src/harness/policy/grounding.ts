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

/**
 * Words that carry a line's meaning beyond its facts: the negations (the meaning guard's own list),
 * limiters and comparisons. A line is the person's only if it has exactly the same ones as the
 * clause it came from.
 */
const MEANING = new Set(
  "unable rarely seldom hardly barely stopped without less fewer worse worst better best more most easier harder than before after always sometimes usually often never".split(" "),
);

/** The meaning words of a text: every form of not is "not"; "no longer" is one word. */
function meaningWords(text: string): Set<string> {
  const toks = tokenize(text);
  const out = new Set<string>();
  toks.forEach((t, i) => {
    if (t === "longer" && toks[i - 1] === "no") return;
    if (t === "no" && toks[i + 1] === "longer") {
      out.add("no longer");
      return;
    }
    const neg = negationWord(t);
    if (neg) out.add(neg);
    else if (MEANING.has(t)) out.add(t);
  });
  return out;
}

/** Words of substance: not filler, not a negation, not a number. */
const contentWords = (text: string) => tokenize(text).filter((w) => !FILLER.has(w) && !negationWord(w) && !/^\d/.test(w));

/** A turn or note in clauses: split at , ; . ! ? and at "but", "and", "though". */
const clausesOf = (text: string) =>
  text
    .split(/[,;.!?\n]+|\b(?:but|and|though|although)\b/i)
    .map((c) => c.trim())
    .filter(Boolean);

interface Clause {
  text: string;
  /** Which source (turn or note) it is from: later wins a tie, so a correction beats what it corrects. */
  turn: number;
  index: number;
}

/**
 * The clause a line was built from: the one sharing most of its words of substance (filler doesn't
 * count); on a tie the latest. With no word of substance in the line, any shared word decides.
 */
function sourceClause(text: string, sources: string[]): Clause | undefined {
  const content = new Set(contentWords(text).map(stem));
  const any = new Set(tokenize(text).map(stem));
  const mine = content.size ? content : any;
  let best: { clause: Clause; shared: number } | undefined;
  sources.forEach((src, turn) =>
    clausesOf(src).forEach((c, index) => {
      const shared = new Set(tokenize(c).map(stem).filter((w) => mine.has(w))).size;
      if (shared > 0 && shared >= (best?.shared ?? 0)) best = { clause: { text: c, turn, index }, shared };
    }),
  );
  return best?.clause;
}

const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));

/** "A worse than B" is not "B worse than A": the words of substance they share come in the same order. */
function sameOrder(line: string, clause: string): boolean {
  if (!/\bthan\b/i.test(line) && !/\bthan\b/i.test(clause)) return true;
  const theirs = contentWords(clause).map(stem);
  const shared = contentWords(line)
    .map(stem)
    .filter((w) => theirs.includes(w));
  const order = shared.map((w) => theirs.indexOf(w));
  return order.every((v, i) => i === 0 || v >= order[i - 1]);
}

/**
 * Whether the line changes the meaning of the clause it was built from: a "no" or "not" added or
 * dropped, a limiter or comparison added or dropped, or a comparison turned round. Null when it
 * keeps it (or nothing it shares words with exists, which the other checks judge).
 */
export function meaningChange(text: string, sources: string[]): "no or not" | "dropped no" | "changed" | null {
  const from = sourceClause(text, sources);
  if (!from) return null;
  const line = meaningWords(text);
  const theirs = meaningWords(from.text);
  const negs = (set: Set<string>) => [...set].filter((w) => negationWord(w) || w === "no longer");
  if (negs(line).some((w) => !theirs.has(w))) return "no or not";
  if (negs(theirs).some((w) => !line.has(w))) return "dropped no";
  // A comparison or limiter the clause doesn't have, or one turned round. (One the line leaves out makes it not the person's, without a reason to show.)
  if ([...line].some((w) => !theirs.has(w)) || !sameOrder(text, from.text)) return "changed";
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
 * Where one line comes from, for the approval card: see LineSource. "You said this" is conservative:
 * every word of substance is in ONE clause of ONE thing the person typed (the clause sharing most;
 * the latest on a tie), with the same negations, limiters and comparisons, in the same order. When
 * in doubt a line is added, and unticked.
 */
export function groundLine(text: string, src: GroundSources): ReviewLine {
  const detail = addedFact(text, src);
  if (detail) return { text, source: "added", detail };
  const content = contentWords(text);
  const from = sourceClause(text, src.userTexts);
  if (from) {
    const theirs = stems([from.text]);
    // With no word of substance ("Yes, I do."), every word must be one they typed in that clause.
    const covered = content.length ? content.every((w) => theirs.has(stem(w))) : tokenize(text).every((w) => theirs.has(stem(w)));
    const same = sameSet(meaningWords(text), meaningWords(from.text)) && sameOrder(text, from.text);
    if (covered && same) return { text, source: "you" };
  }
  const known = stems([...src.userTexts, ...src.notes.map((n) => n.text)]);
  const own = stems(src.userTexts);
  const missing = content.filter((w) => !own.has(stem(w)));
  if (content.length && missing.length && content.every((w) => known.has(stem(w)))) return { text, source: "notes" };
  return { text, source: "added" };
}

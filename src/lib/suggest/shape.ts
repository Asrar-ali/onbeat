import { normalize, tokenize } from "@/lib/text";
import { isMedicineWord } from "./health-terms";
import type { Reply } from "@/lib/types";
import { isSensitiveQuestion, typedBacks } from "./guard";
import { notSureReplies } from "./local-answers";

/** Lines that only buy time. They live in the floor bar, never among the numbered replies (UX-07, UX-32). */
const STALL =
  /^(?:please |just )?(?:one|a) (?:moment|minute|second|sec)\b|^(?:please |just )?wait\b|^hold on\b|^hang on\b|^give me a (?:moment|minute|second|sec)\b|^let me think\b|^bear with me\b/;
/** A question that is answered yes or no. */
const YES_NO = /^(?:are|is|am|do|does|did|can|could|have|has|had|will|would|should|shall|may|was|were)\b/;
const YES = /^(?:yes|yeah|yep|yup)\b/;
const NO = /^(?:no|nope|nah)\b/;

const sentences = (text: string) => text.split(/(?<=[.!?])\s+/).filter((s) => s.trim());

/** Speech to text drops the "?": a sentence that starts like a question is one. */
const QUESTION_START = /^(?:is|are|do|does|did|have|has|how|when|what|which|who|can|will)\b/;
const isQuestion = (s: string) => s.trim().endsWith("?") || QUESTION_START.test(normalize(s).trim());

/** The last question in the line is one with a yes or no answer, not "tea or coffee?" or "what size?". */
function asksYesNo(partnerSaid: string): boolean {
  const last = sentences(partnerSaid).findLast(isQuestion);
  if (!last) return false;
  const s = normalize(last);
  return YES_NO.test(s) && !/\bor\b/.test(s);
}

/** A question about when, how long or whether before: medicine history, which only a note can answer. */
const HISTORY =
  /\b(?:first time|(?:still|currently) (?:taking|on|using|take)|how long|how many (?:days|weeks|months|years)|when did you (?:last|start|begin|take|stop)|last (?:time|dose)|been (?:taking|on|using)|(?:taken|tried|used) (?:this|it|that|\w+) before|how often|since when|ever (?:taken|tried|been on))\b/;
/** A note that says something about time, how long or whether it goes on. */
const HISTORY_CUE = /\b(?:still|currently|since|for \d+|years?|months?|weeks?|days?|started|began|first|last|every|daily|ago|new|never|before|used to|twice|once)\b/i;

const asksHistory = (partnerSaid: string) =>
  sentences(partnerSaid).some((s) => isQuestion(s) && HISTORY.test(normalize(s)));

/** Words of a question that are not its subject (the medicine, the thing asked about). */
const NOT_SUBJECT = new Set(
  "pills pill medicine medicines medication medications meds tablets drug drugs are you is this that your the a an on in of it one still taking take took been long have has had when did last time first how many days weeks months years often since ever before taken tried used using what does do were was i my me to for with and or any currently ago".split(" "),
);
/** Words that state how long, when or how often: a reply may say them only if a note or the person did. */
const DURATION = /^(?:\d+|years?|months?|weeks?|days?|ago|since|always|first|never|before|once|twice|every|daily|last|ever|new|started|began|stopped|long|forever|lifetime|while|ages|lately|recently|bit)$/;

const BARE = new Set(["yes", "yeah", "yep", "yup", "no", "nope", "nah", "not", "am", "please", "sure"]);

/** A note answers the question when it says something about time AND names what the question is about. */
function notesAnswer(reply: Reply, question: string): boolean {
  const subject = tokenize(question).filter((w) => w.length > 1 && !NOT_SUBJECT.has(w));
  const notes = Object.values(reply.noteTexts ?? {});
  // No subject ("this one", "this"): a note that says when answers only if its medicine is named in the
  // partner's line or in the reply, and a bare yes or no never stands ("this one" may be a new medicine).
  const asked = new Set(tokenize(question));
  const given = new Set(tokenize(reply.text));
  const bare = tokenize(reply.text).every((w) => NOT_SUBJECT.has(w) || BARE.has(w));
  const names = (t: string) => (subject.length ? tokenize(t).some((w) => subject.includes(w)) : !bare && tokenize(t).some((w) => isMedicineWord(w) && (asked.has(w) || given.has(w))));
  const backing = notes.filter((t) => HISTORY_CUE.test(t) && names(t));
  if (!backing.length) return false;
  // How long, since when: only as the note says it.
  const said = new Set(backing.flatMap((t) => tokenize(t)));
  return tokenize(reply.text).every((w) => !DURATION.test(w) || said.has(w));
}

/** The person's typed words back the reply: same yes or no, and no duration or time word they did not type. */
function typedAnswers(typed: string, reply: Reply): boolean {
  if (!typedBacks(typed, reply.text)) return false;
  const said = new Set(tokenize(typed));
  return tokenize(reply.text).every((w) => !DURATION.test(w) || said.has(w));
}

/** The reply is on the "Not sure." / "Let me type that." shelf, or the person's own. */
const filler = (list: Reply[]): Reply[] => {
  const out = [...list];
  for (const r of notSureReplies()) if (out.length < 2 && !out.some((o) => o.text === r.text)) out.push(r);
  return out.slice(0, 3);
};

/** Direct answers first: a reply that starts with yes or no goes before the rest. */
const directFirst = (list: Reply[]) => [...list.filter((r) => YES.test(normalize(r.text)) || NO.test(normalize(r.text))), ...list.filter((r) => !(YES.test(normalize(r.text)) || NO.test(normalize(r.text))))];

/**
 * A medicine-history question ("first time on this one?", "still taking it?", "how long?") is answered
 * only by a note that says it, or by words the person typed. Every other model reply is dropped, and
 * "Not sure." and "Let me type that." are offered after the ones that stand.
 */
function historyReplies(kept: Reply[], typed: string, partnerSaid: string): Reply[] {
  const question = sentences(partnerSaid).filter((s) => isQuestion(s) && HISTORY.test(normalize(s))).join(" ");
  const stands = kept.filter((r) => r.source === "phrase" || notesAnswer(r, question) || typedAnswers(typed, r));
  return [...stands, ...notSureReplies()].slice(0, 3);
}

/**
 * The replies as they are shown. Stall lines are taken out, and for a yes or no question the first reply is
 * Yes, the second No, then something that says more, or "Not sure." Health, identity and consent questions
 * are left to the guard, which never lets a yes or no stand without something behind it.
 */
export function shapeReplies(replies: Reply[], partnerSaid: string, typed = "", health = false): Reply[] {
  // Stall lines, the guard's "One moment, let me type that." too, never take a numbered slot: they live in the floor bar.
  const kept = replies.filter((r) => r.source === "phrase" || !STALL.test(normalize(r.text)));
  if (!partnerSaid) return kept;
  const sensitive = isSensitiveQuestion(partnerSaid);
  if ((sensitive || health) && asksHistory(partnerSaid)) return historyReplies(kept, typed, partnerSaid);
  const yesNo = asksYesNo(partnerSaid);
  // Health, identity and consent: only what stands is shown, never alone ("Not sure." fills), direct answers first.
  if (sensitive) return yesNo || kept.length < 2 ? filler(directFirst(kept)) : kept;
  if (!yesNo) return kept;
  const model = kept.filter((r) => r.source !== "phrase");
  const yes = model.find((r) => YES.test(normalize(r.text))) ?? { text: "Yes.", noteIds: [], source: "model" as const };
  const no = model.find((r) => NO.test(normalize(r.text))) ?? { text: "No.", noteIds: [], source: "model" as const };
  const more = kept.filter((r) => r !== yes && r !== no && !(r.source !== "phrase" && (YES.test(normalize(r.text)) || NO.test(normalize(r.text)))));
  return [yes, no, ...(more.length ? more : [notSureReplies()[0]])].slice(0, 3);
}

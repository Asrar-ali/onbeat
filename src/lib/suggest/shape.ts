import { normalize } from "@/lib/text";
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

/** The last question in the line is one with a yes or no answer, not "tea or coffee?" or "what size?". */
function asksYesNo(partnerSaid: string): boolean {
  const last = sentences(partnerSaid).findLast((s) => s.trim().endsWith("?"));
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
  sentences(partnerSaid).some((s) => s.trim().endsWith("?") && HISTORY.test(normalize(s)));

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
function historyReplies(kept: Reply[], typed: string): Reply[] {
  const stands = kept.filter(
    (r) => r.source === "phrase" || Object.values(r.noteTexts ?? {}).some((t) => HISTORY_CUE.test(t)) || typedBacks(typed, r.text),
  );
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
  if ((sensitive || health) && asksHistory(partnerSaid)) return historyReplies(kept, typed);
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

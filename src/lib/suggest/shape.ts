import { normalize } from "@/lib/text";
import type { Reply } from "@/lib/types";
import { HOLD_ON_REPLY, isSensitiveQuestion } from "./guard";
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

/**
 * The replies as they are shown. Stall lines are taken out, and for a yes or no question the first reply is
 * Yes, the second No, then something that says more, or "Not sure." Health, identity and consent questions
 * are left to the guard, which never lets a yes or no stand without something behind it.
 */
export function shapeReplies(replies: Reply[], partnerSaid: string): Reply[] {
  const kept = replies.filter((r) => r.source === "phrase" || r.text === HOLD_ON_REPLY || !STALL.test(normalize(r.text)));
  if (!partnerSaid || !asksYesNo(partnerSaid) || isSensitiveQuestion(partnerSaid)) return kept;
  const model = kept.filter((r) => r.source !== "phrase");
  const yes = model.find((r) => YES.test(normalize(r.text))) ?? { text: "Yes.", noteIds: [], source: "model" as const };
  const no = model.find((r) => NO.test(normalize(r.text))) ?? { text: "No.", noteIds: [], source: "model" as const };
  const more = kept.filter((r) => r !== yes && r !== no && !(r.source !== "phrase" && (YES.test(normalize(r.text)) || NO.test(normalize(r.text)))));
  return [yes, no, ...(more.length ? more : [notSureReplies()[0]])].slice(0, 3);
}

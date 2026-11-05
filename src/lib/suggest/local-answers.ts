import type { Note, Reply } from "@/lib/types";
import { isSensitiveQuestion, ownIdentityValues } from "./guard";

/** Offered when nothing in the notes answers, or when no reply that is backed by them is left (UX-06). */
export const NOT_SURE_REPLY = "Not sure.";
export const LET_ME_TYPE_REPLY = "Let me type that.";
export const notSureReplies = (): Reply[] => [
  { text: NOT_SURE_REPLY, noteIds: [], source: "model" },
  { text: LET_ME_TYPE_REPLY, noteIds: [], source: "model" },
];

const BIRTH = /\b(?:date of birth|birth ?date|dob|born|birthday)\b/i;
/** Only a question to the person about themselves ("Any allergies?", "What medications are you on?"), not one about a prescription or an item ("Which medication is it for?"). */
const ALLERGY = /\b(?:any|your|are you|do you have)\b[^?.!]*\ballerg\w*|\ballergic\b|\bepipen\b/i;
const MEDICATION =
  /\b(?:any|your|current)\s+(?:regular\s+)?(?:medications?|medicines?|meds|pills|tablets)\b|\b(?:what|which)\s+(?:medications?|medicines?|meds|pills|tablets)\s+(?:are|do)\s+you\b|\bdo you take\b|\bare you (?:taking|on)\b|\btaking any\b/i;

/** The clauses of a note, one fact each. */
const clauses = (text: string) =>
  text
    .split(/[.!?\n;]+/)
    .map((c) => c.trim())
    .filter(Boolean);

const NONE = /^(?:none|nil|nkda|no|no known(?: \w+)? allergies)$/i;

function allergyOf(clause: string): string | undefined {
  if (/^no known (?:\w+ )?allergies$/i.test(clause)) return "I have no known allergies.";
  const listed = /^(?:my )?allerg(?:y|ies)(?: is| are)?:?\s+(.+)$/i.exec(clause)?.[1];
  if (listed) return NONE.test(listed) ? "I have no known allergies." : `I'm allergic to ${listed}.`;
  const to = /^(?:i am |i'm )?allergic to (.+)$/i.exec(clause)?.[1];
  return to ? `I'm allergic to ${to}.` : undefined;
}

function medicationOf(clause: string): string | undefined {
  const listed = /^(?:my )?(?:medications?|meds|medicines?)(?: is| are)?:?\s+(.+)$/i.exec(clause)?.[1];
  if (listed) return `I take ${listed}.`;
  const takes = /^i (?:take|am taking|'m taking|am on|'m on) (.+)$/i.exec(clause)?.[1];
  return takes ? `I take ${takes}.` : undefined;
}

/**
 * A date of birth, allergy or medication question, answered from the person's own notes with no model:
 * the words come from the note, so nothing can be made up, and it is there at once. With nothing in the
 * notes that answers, the replies are "Not sure." and "Let me type that." Null when the line asks none of these.
 * Only notes about the person count (a note about someone else's medicines is not their answer).
 */
export function answerFromNotes(partnerSaid: string, notes: readonly Note[]): Reply[] | null {
  if (!partnerSaid || !isSensitiveQuestion(partnerSaid)) return null;
  const topics = [
    { asked: BIRTH.test(partnerSaid), find: (n: Note) => ownIdentityValues("birth", n.text).slice(0, 1).map((v) => `My date of birth is ${v}.`) },
    { asked: ALLERGY.test(partnerSaid), find: (n: Note) => clauses(n.text).flatMap((c) => allergyOf(c) ?? []) },
    { asked: MEDICATION.test(partnerSaid), find: (n: Note) => clauses(n.text).flatMap((c) => medicationOf(c) ?? []) },
  ].filter((t) => t.asked);
  if (topics.length === 0) return null;
  const mine = notes.filter((n) => n.kind === "about-me" || n.pinned);
  const replies: Reply[] = [];
  for (const topic of topics) {
    for (const note of mine) {
      for (const text of topic.find(note)) {
        if (replies.some((r) => r.text === text)) continue;
        replies.push({ text, noteIds: [note.id], noteTexts: { [note.id]: note.text }, source: "model" });
      }
    }
  }
  const out = replies.slice(0, 2);
  const typeIt = notSureReplies()[1];
  return out.length ? [...out, typeIt] : notSureReplies();
}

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

/** The question is put to the person ("you", "your") and about no one else: "Is your son allergic to latex?" is not. */
const TO_THEM = /\b(?:you|your|you're|you've|yourself)\b/i;
const SOMEONE_ELSE =
  /\b(?:she|he|they|her|his|him|their|them|someone|anyone|son|daughter|child|children|kid|kids|baby|mom|mum|mother|dad|father|husband|wife|partner|brother|sister|friend|patient|spouse|parents?)\b/i;
/** A short question with no subject is put to them: "Any allergies?", "Any medications?". */
const SHORT_ASK = /^(?:any|anything|allergies|medications?|meds)\b/i;
/** "Where were you born?" asks for a place, not a date. */
const PLACE = /\bwhere\b/i;

function asksThem(partnerSaid: string, topic: RegExp, birth = false): boolean {
  return partnerSaid
    .split(/(?<=[.!?])\s+/)
    .some((s) => topic.test(s) && (TO_THEM.test(s) || SHORT_ASK.test(s.trim())) && !SOMEONE_ELSE.test(s) && !(birth && PLACE.test(s)));
}

/** The clauses of a note, one fact each. A full stop in "Dr. Chen" or "81.5 mg" does not end one. */
const clauses = (text: string) =>
  text
    .split(/(?<!\b(?:Dr|Mr|Mrs|Ms))[.!?]+(?=\s|$)|[\n;]+/)
    .map((c) => c.trim())
    .filter(Boolean);

const NONE = /^(?:none|nil|nkda|no|no known(?: \w+)? allergies)$/i;

/** What one clause says is an allergy: "none" for no known allergies, else the thing, as the note writes it. */
function allergyOf(clause: string): string | undefined {
  if (/^no known (?:\w+ )?allergies$/i.test(clause)) return "none";
  const listed = /^(?:my )?allerg(?:y|ies)(?: is| are)?:?\s+(.+)$/i.exec(clause)?.[1];
  if (listed) return NONE.test(listed) ? "none" : listed;
  return /^(?:i am |i'm )?allergic to (.+)$/i.exec(clause)?.[1];
}

function medicationOf(clause: string): string | undefined {
  const listed = /^(?:my )?(?:medications?|meds|medicines?)(?: is| are)?:?\s+(.+)$/i.exec(clause)?.[1];
  if (listed) return listed;
  return /^i (?:take|am taking|'m taking|am on|'m on) (.+)$/i.exec(clause)?.[1];
}

/**
 * A date of birth, allergy or medication question put to the person, answered from their own notes with no
 * model: the words come from the note, so nothing can be made up, and it is there at once. All the allergies
 * (or medications) the notes give are one reply. With nothing in the notes that answers, the replies are "Not sure."
 * and "Let me type that." Null when the line asks none of these of the person (a question about their son, or
 * about an item, goes to the model). Only notes about the person count.
 */
export function answerFromNotes(partnerSaid: string, notes: readonly Note[]): Reply[] | null {
  if (!partnerSaid || !isSensitiveQuestion(partnerSaid)) return null;
  const mine = notes.filter((n) => n.kind === "about-me" || n.pinned);
  const replies: Reply[] = [];
  const add = (text: string, from: Note[]) =>
    replies.push({ text, noteIds: from.map((n) => n.id), noteTexts: Object.fromEntries(from.map((n) => [n.id, n.text])), source: "notes" });

  if (asksThem(partnerSaid, BIRTH, true)) {
    for (const note of mine) {
      const value = ownIdentityValues("birth", note.text)[0];
      if (value) {
        add(`My date of birth is ${value}.`, [note]);
        break;
      }
    }
  }
  const gather = (find: (clause: string) => string | undefined) => {
    const values: string[] = [];
    const from: Note[] = [];
    for (const note of mine) {
      const found = clauses(note.text).flatMap((c) => find(c) ?? []);
      if (found.length) from.push(note);
      for (const v of found) if (!values.includes(v)) values.push(v);
    }
    return { values, from };
  };
  if (asksThem(partnerSaid, ALLERGY)) {
    const { values, from } = gather(allergyOf);
    const things = values.filter((v) => v !== "none");
    if (things.length) add(`I'm allergic to ${things.join("; ")}.`, from);
    else if (values.length) add("I have no known allergies.", from);
  }
  if (asksThem(partnerSaid, MEDICATION)) {
    const { values, from } = gather(medicationOf);
    if (values.length) add(`I take ${values.join("; ")}.`, from);
  }
  // Something was asked of them that the notes cannot answer, or a question that was not about them at all.
  const asked = asksThem(partnerSaid, BIRTH, true) || asksThem(partnerSaid, ALLERGY) || asksThem(partnerSaid, MEDICATION);
  if (!asked) return null;
  return replies.length ? [...replies.slice(0, 2), notSureReplies()[1]] : notSureReplies();
}

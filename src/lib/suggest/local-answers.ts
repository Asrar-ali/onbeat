import type { Note, Reply } from "@/lib/types";
import { isSensitiveQuestion, ownIdentityValues } from "./guard";

/** Offered when nothing in the notes answers, or when no reply that is backed by them is left (UX-06). */
export const NOT_SURE_REPLY = "Not sure.";
export const LET_ME_TYPE_REPLY = "Let me type that.";
export const notSureReplies = (): Reply[] => [
  { text: NOT_SURE_REPLY, noteIds: [], source: "model" },
  { text: LET_ME_TYPE_REPLY, noteIds: [], source: "model" },
];

/**
 * An allow-list: a question is answered from the person's notes only when it is plainly put to them about
 * themselves, in one of these shapes. Anything else ("Is your cat allergic?", "Does your family have allergies?",
 * "Were you born in Canada?", "Do you take your medication with food?") goes to the model. Each shape ends the
 * sentence (a short "please" or "currently" may follow), so a question that carries on to something else is not matched.
 */
const TAIL = String.raw`(?:[,\s]+(?:please|again|currently|right now|at the moment|regularly|daily|every day))?\W*$`;
/** What asks for the thing itself, not how or when: "What are your ...", "Can you confirm your ...", or just "Your ...?". */
const LEAD = String.raw`(?:^|\b(?:what(?:'s| is| are)|tell me|list|confirm|verify|give me|can i (?:have|get)|may i (?:have|get)|could you (?:tell me|give me|confirm)|can you (?:tell me|give me|confirm|verify|state|read))\s+(?:all\s+)?)`;
const MEDS = String.raw`(?:medications?|medicines?|meds|pills|tablets)`;
const BIRTH_NOUN = String.raw`(?:date of birth|birth ?date|birthday|dob)`;
const ALLERGY_NOUN = String.raw`(?:\w+\s+)?allerg(?:y|ies)`;

const SELF: Record<"birth" | "allergy" | "medication", RegExp[]> = {
  birth: [
    new RegExp(String.raw`\b(?:when|what (?:day|year))\s+(?:were|was)\s+you\s+born` + TAIL, "i"),
    new RegExp(String.raw`${LEAD}your\s+${BIRTH_NOUN}` + TAIL, "i"),
  ],
  allergy: [
    new RegExp(String.raw`\b(?:are|were)\s+you\s+(?:allergic|sensitive)\b`, "i"),
    new RegExp(String.raw`\b(?:do\s+you|have\s+you)\s+(?:have|get|got|had|suffer from)\s+any\s+${ALLERGY_NOUN}` + TAIL, "i"),
    new RegExp(String.raw`${LEAD}your\s+${ALLERGY_NOUN}` + TAIL, "i"),
    new RegExp(String.raw`^(?:and\s+)?any\s+${ALLERGY_NOUN}` + TAIL, "i"),
  ],
  medication: [
    new RegExp(String.raw`\bwhat\s+${MEDS}\s+(?:are\s+you\s+(?:on|taking)|do\s+you\s+take)` + TAIL, "i"),
    new RegExp(String.raw`\b(?:do\s+you\s+take|are\s+you\s+(?:taking|on))\s+any\s+${MEDS}` + TAIL, "i"),
    new RegExp(String.raw`${LEAD}your\s+(?:current\s+)?${MEDS}` + TAIL, "i"),
    new RegExp(String.raw`^(?:and\s+)?any\s+${MEDS}` + TAIL, "i"),
  ],
};

/** Belt and braces: even in a shape above, a sentence that names someone else is not about the person. */
const SOMEONE_ELSE =
  /\b(?:she|he|they|her|his|him|their|them|someone|anyone|son|daughter|child|children|kid|kids|baby|mom|mum|mother|dad|father|husband|wife|partner|brother|sister|friend|patient|spouse|parents?|uncle|aunt|cousin|nephew|niece|grand\w+|girlfriend|boyfriend|roommate|caregiver|family|cat|dog|pet)\b/i;

function asksThem(partnerSaid: string, topic: "birth" | "allergy" | "medication"): boolean {
  return partnerSaid
    .split(/(?<=[.!?])\s+/)
    .some((s) => !SOMEONE_ELSE.test(s) && SELF[topic].some((re) => re.test(s.trim())));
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
 * A date of birth, allergy or medication question put to the person about themselves, answered from their own
 * notes with no model: the words come from the note, so nothing can be made up, and it is there at once. All the
 * allergies (or medications) the notes give are one reply. With nothing in the notes that answers, the replies
 * are "Not sure." and "Let me type that." Null (the model answers) when the line asks none of these of the person,
 * or asks all three at once. Only notes about the person count.
 */
export function answerFromNotes(partnerSaid: string, notes: readonly Note[]): Reply[] | null {
  if (!partnerSaid || !isSensitiveQuestion(partnerSaid)) return null;
  const asked = {
    birth: asksThem(partnerSaid, "birth"),
    allergy: asksThem(partnerSaid, "allergy"),
    medication: asksThem(partnerSaid, "medication"),
  };
  const count = Object.values(asked).filter(Boolean).length;
  // Three answers and "Let me type that." would not fit the replies shown: the model takes it.
  if (count === 0 || count > 2) return null;

  const mine = notes.filter((n) => n.kind === "about-me" || n.pinned);
  const replies: Reply[] = [];
  const add = (text: string, from: Note[]) =>
    replies.push({ text, noteIds: from.map((n) => n.id), noteTexts: Object.fromEntries(from.map((n) => [n.id, n.text])), source: "notes" });

  if (asked.birth) {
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
  if (asked.allergy) {
    const { values, from } = gather(allergyOf);
    const things = values.filter((v) => v !== "none");
    if (things.length) add(`I'm allergic to ${things.join("; ")}.`, from);
    else if (values.length) add("I have no known allergies.", from);
  }
  if (asked.medication) {
    const { values, from } = gather(medicationOf);
    if (values.length) add(`I take ${values.join("; ")}.`, from);
  }
  return replies.length ? [...replies, notSureReplies()[1]] : notSureReplies();
}

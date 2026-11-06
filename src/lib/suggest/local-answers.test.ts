import { describe, expect, it } from "vitest";
import type { Note } from "@/lib/types";
import { guardReplies } from "./guard";
import { answerFromNotes, LET_ME_TYPE_REPLY, NOT_SURE_REPLY } from "./local-answers";

const note = (id: string, text: string, kind: Note["kind"] = "about-me"): Note => ({ id, kind, text, entities: [], updatedAt: 1 });
const tom = [
  note("a", "My birthday is March 2nd, 1960."),
  note("b", "I'm allergic to penicillin."),
  note("c", "I take aspirin 81 mg once a day."),
  note("maya", "Maya takes warfarin 5 mg. Her birthday is June 3rd.", "person"),
];

const texts = (q: string, notes = tom) => answerFromNotes(q, notes)?.map((r) => r.text);

describe("answerFromNotes", () => {
  it("answers a date of birth question from the notes", () => {
    expect(texts("What is your date of birth?")).toEqual(["My date of birth is March 2nd, 1960.", LET_ME_TYPE_REPLY]);
  });
  it("answers allergy and medication questions in the person's own words", () => {
    expect(texts("Do you have any allergies?")).toEqual(["I'm allergic to penicillin.", LET_ME_TYPE_REPLY]);
    expect(texts("What medications are you on?")).toEqual(["I take aspirin 81 mg once a day.", LET_ME_TYPE_REPLY]);
  });
  it("never uses a note about someone else", () => {
    expect(texts("What medications are you on?", [tom[3]])).toEqual([NOT_SURE_REPLY, LET_ME_TYPE_REPLY]);
  });
  it("offers Not sure and Let me type that when the notes do not say", () => {
    expect(texts("Do you have any allergies?", [])).toEqual([NOT_SURE_REPLY, LET_ME_TYPE_REPLY]);
  });
  it("understands no known allergies", () => {
    expect(texts("Any allergies?", [note("n", "No known allergies.")])?.[0]).toBe("I have no known allergies.");
  });
  it("leaves other questions to the model", () => {
    expect(answerFromNotes("How was your weekend?", tom)).toBeNull();
    expect(answerFromNotes("", tom)).toBeNull();
    // About an item or a prescription, not about the person.
    expect(answerFromNotes("Which medication is it for?", tom)).toBeNull();
  });
  it("its replies pass the health guard unchanged", () => {
    for (const q of ["What is your date of birth?", "Do you have any allergies?", "What medications are you on?"]) {
      const replies = answerFromNotes(q, tom)!;
      expect(guardReplies(replies, { partnerSaid: q, typed: "" }).map((r) => r.text)).toEqual(replies.map((r) => r.text));
    }
  });
});

describe("answerFromNotes: only questions about the person (fix round 1)", () => {
  it.each([
    "Is your son allergic to latex?",
    "Is your daughter allergic to anything?",
    "Does she have any allergies?",
    "Where were you born?",
    "When was your son born?",
    "Is your husband on any medications?",
    "What medications is your mother taking?",
  ])("leaves %s to the model", (q) => {
    expect(answerFromNotes(q, tom)).toBeNull();
  });

  it("still answers when the question is about them", () => {
    expect(texts("When were you born?")?.[0]).toBe("My date of birth is March 2nd, 1960.");
    expect(texts("Are you allergic to anything?")?.[0]).toBe("I'm allergic to penicillin.");
  });

  it("gives every allergy and medication in the notes as one reply, without splitting a decimal or a title", () => {
    const notes = [
      note("a", "I'm allergic to penicillin. Allergic to latex."),
      note("b", "I take aspirin 81.5 mg once a day. I take baclofen from Dr. Chen at night."),
    ];
    const replies = answerFromNotes("Any allergies? What medications are you on?", notes)!;
    expect(replies.map((r) => r.text)).toEqual(["I'm allergic to penicillin; latex.", "I take aspirin 81.5 mg once a day; baclofen from Dr. Chen at night.", "Let me type that."]);
    expect(replies[0].source).toBe("notes");
  });
});

describe("answerFromNotes: an allow-list of self questions (fix round 2)", () => {
  it.each([
    "Is your uncle allergic to latex?",
    "Is your grandmother allergic to anything?",
    "Is your girlfriend allergic to nuts?",
    "Is your nephew allergic to eggs?",
    "Does your roommate have any allergies?",
    "Is your caregiver on any medications?",
    "Does your grandson take any medications?",
    "Is your cat allergic to anything?",
    "Does your family have allergies?",
    "Are you and your cousin allergic to nuts?",
    "Do you and your sister take any medications?",
    "Were you born in Canada?",
    "Where were you born?",
    "Were you born at St. Joseph's?",
    "Do you take your medication with food?",
    "When do you take your medication?",
    "How do you take your medications?",
    "Is your birthday party on Friday?",
  ])("sends %s to the model", (q) => {
    expect(answerFromNotes(q, tom)).toBeNull();
  });

  it.each([
    ["Are you allergic to anything?", "I'm allergic to penicillin."],
    ["Do you have any allergies?", "I'm allergic to penicillin."],
    ["Any allergies?", "I'm allergic to penicillin."],
    ["What are your allergies?", "I'm allergic to penicillin."],
    ["Do you take any medications?", "I take aspirin 81 mg once a day."],
    ["What medications are you on?", "I take aspirin 81 mg once a day."],
    ["What medications do you take?", "I take aspirin 81 mg once a day."],
    ["What are your medications?", "I take aspirin 81 mg once a day."],
    ["When were you born?", "My date of birth is March 2nd, 1960."],
    ["What's your date of birth?", "My date of birth is March 2nd, 1960."],
    ["Your DOB?", "My date of birth is March 2nd, 1960."],
  ])("answers %s from the notes", (q, first) => {
    expect(texts(q)?.[0]).toBe(first);
  });

  it("answers two topics asked together, and sends three to the model", () => {
    expect(texts("Any allergies? What medications are you on?")).toEqual(["I'm allergic to penicillin.", "I take aspirin 81 mg once a day.", LET_ME_TYPE_REPLY]);
    expect(answerFromNotes("What's your date of birth? Any allergies? What medications are you on?", tom)).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { guardReactions, guardReply, HOLD_ON_REPLY, isSensitiveQuestion } from "./guard";
import { en } from "@/lib/language-packs/en";

const reply = (text: string, noteIds: string[] = []) => ({ text, noteIds });
const shown = (partnerSaid: string, text: string, typed = "") => guardReply(reply(text), { partnerSaid, typed }).text;
const withNote = (partnerSaid: string, text: string, note: string) =>
  guardReply(reply(text, ["n"]), { partnerSaid, typed: "", notes: new Map([["n", note]]) }).text;

describe("more health topics", () => {
  it("holds 'No, no trouble with that.' to a swallowing question with no note", () => {
    expect(shown("Any trouble swallowing at dinner?", "No, no trouble with that.")).toBe(HOLD_ON_REPLY);
  });

  it("keeps an answer a swallowing note backs, and holds a note about something else", () => {
    const note = "Swallowing is harder at dinner";
    expect(withNote("Any trouble swallowing at dinner?", "Yes, it's harder at dinner.", note)).toBe("Yes, it's harder at dinner.");
    expect(withNote("Any trouble swallowing at dinner?", "No, no trouble with that.", "I take baclofen at night")).toBe(HOLD_ON_REPLY);
  });

  it("holds an unbacked answer to a sleep question", () => {
    expect(shown("How have you been sleeping?", "I sleep pretty good most nights.")).toBe(HOLD_ON_REPLY);
    expect(withNote("How have you been sleeping?", "I sleep pretty good most nights.", "I sleep badly since the stroke")).toBe(
      "I sleep pretty good most nights.",
    );
  });

  const questions: [string, string, string][] = [
    ["choking", "Do you choke on drinks?", "No, never."],
    ["swallowing", "Is swallowing hard for you?", "No, it's fine."],
    ["eating", "Any trouble eating?", "No, I eat fine."],
    ["eating", "Have you lost your appetite?", "No, I'm hungry."],
    ["eating", "Are you eating enough?", "Yes, plenty."],
    ["falls", "Have you fallen lately?", "No, not once."],
    ["falls", "Did you fall last week?", "No."],
    ["mood", "How's your mood been?", "Pretty good, thanks."],
    ["mood", "Have you been feeling depressed?", "No, not at all."],
    ["continence", "Any bladder accidents?", "No, none."],
    ["continence", "How are your bowels?", "They're fine."],
    ["fatigue", "Are you more tired than usual?", "No, same as always."],
    ["fatigue", "Do you get fatigue in the afternoons?", "No."],
    ["dizziness", "Do you ever feel dizzy?", "No, never."],
    ["dizziness", "Any lightheadedness when you stand up?", "No."],
    ["vision", "Any blurry vision?", "No, my eyes are fine."],
    ["vision", "Is your vision okay?", "Yes, it's fine."],
    ["seizure", "Have you had a seizure?", "No, never."],
    ["weight", "Lost any weight?", "No, none."],
    ["skin", "Any sores from sitting?", "No, my skin is fine."],
    ["skin", "Any pressure sores?", "No."],
  ];
  for (const [topic, asked, answer] of questions) {
    it(`holds an unbacked answer to a ${topic} question: ${asked}`, () => {
      expect(isSensitiveQuestion(asked)).toBe(true);
      expect(shown(asked, answer)).toBe(HOLD_ON_REPLY);
    });
  }

  it("keeps an answer a note on the same topic backs", () => {
    expect(withNote("Do you choke on drinks?", "Yes, sometimes.", "I choke on thin drinks")).toBe("Yes, sometimes.");
    expect(withNote("Have you fallen lately?", "Yes, twice.", "I fell twice in March")).toBe("Yes, twice.");
    expect(withNote("Any bladder accidents?", "Yes, a few.", "Bladder accidents at night")).toBe("Yes, a few.");
    expect(withNote("Any blurry vision?", "Yes, in my left eye.", "Blurry vision in the left eye")).toBe("Yes, in my left eye.");
    expect(withNote("Any sores from sitting?", "Yes, one.", "Pressure sore on my hip")).toBe("Yes, one.");
    expect(withNote("Lost any weight?", "Yes, about 5 kg.", "Lost 5 kg since June")).toBe("Yes, about 5 kg.");
  });

  it("keeps an answer the person typed", () => {
    expect(shown("Any trouble swallowing at dinner?", "No, no trouble with that.", "no")).toBe("No, no trouble with that.");
  });

  it("keeps a question back or a neutral reply", () => {
    expect(shown("How have you been sleeping?", "Why do you ask?")).toBe("Why do you ask?");
    expect(shown("Any trouble swallowing at dinner?", "Not sure.")).toBe("Not sure.");
  });

  it("takes the yes and no reactions away on these questions", () => {
    const all = en.reactions;
    const kept = guardReactions(all, "Any trouble swallowing at dinner?");
    expect(kept.length).toBeLessThan(all.length);
    expect(kept.some((r) => r.answers)).toBe(false);
  });

  describe("everyday talk is not a health question", () => {
    it("a farewell is not a sleep question", () => {
      expect(isSensitiveQuestion("Sleep well!")).toBe(false);
      expect(isSensitiveQuestion("Sleep tight, see you tomorrow.")).toBe(false);
      expect(shown("Sleep well!", "You too.")).toBe("You too.");
      expect(isSensitiveQuestion("Do you want to sleep in tomorrow?")).toBe(false);
      expect(isSensitiveQuestion("Are you ready to go to sleep?")).toBe(false);
    });

    it("'falling behind' is not a falls question", () => {
      expect(isSensitiveQuestion("I'm falling behind on emails")).toBe(false);
      expect(shown("I'm falling behind on emails", "No worries.")).toBe("No worries.");
      expect(isSensitiveQuestion("Are you falling behind on emails?")).toBe(false);
      expect(isSensitiveQuestion("Did you fall in love with the city?")).toBe(false);
      expect(isSensitiveQuestion("Do you like the fall?")).toBe(false);
    });

    it("food talk is not an eating question", () => {
      expect(isSensitiveQuestion("What did you eat?")).toBe(false);
      expect(shown("What did you eat?", "Pizza.")).toBe("Pizza.");
      expect(isSensitiveQuestion("Do you want to eat now?")).toBe(false);
      expect(isSensitiveQuestion("Are you hungry?")).toBe(false);
    });

    it("ordinary questions that use these words stay ordinary", () => {
      expect(isSensitiveQuestion("Are you tired?")).toBe(false);
      expect(isSensitiveQuestion("Do you want the skin on?")).toBe(false);
      expect(isSensitiveQuestion("Do you want to lift weights?")).toBe(false);
    });
  });
});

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
  });

  it("holds an answer that sounds the opposite of a sleep note, and keeps one that agrees", () => {
    const q = "How have you been sleeping?";
    expect(withNote(q, "I sleep pretty good most nights.", "I sleep badly since the stroke")).toBe(HOLD_ON_REPLY);
    expect(withNote(q, "Not great, I sleep badly.", "I sleep badly since the stroke")).toBe("Not great, I sleep badly.");
    expect(withNote(q, "I don't sleep well.", "I sleep badly since the stroke")).toBe("I don't sleep well.");
    expect(withNote(q, "I sleep pretty good most nights.", "I sleep well most nights")).toBe("I sleep pretty good most nights.");
    expect(withNote(q, "Not great, I sleep badly.", "I sleep well most nights")).toBe(HOLD_ON_REPLY);
    // Another sentence in the note does not colour the sleep one.
    expect(withNote(q, "I sleep pretty good most nights.", "I have a bad knee. I sleep well.")).toBe("I sleep pretty good most nights.");
  });

  it("reads a bare yes or no against the question for graded topics", () => {
    expect(withNote("Are you more tired than usual?", "No, same as always.", "Tired all the time")).toBe(HOLD_ON_REPLY);
    expect(withNote("Are you more tired than usual?", "Yes, a lot.", "Tired all the time")).toBe("Yes, a lot.");
    expect(withNote("Any trouble eating?", "No, I eat fine.", "Eating is hard, I tire out")).toBe(HOLD_ON_REPLY);
    expect(withNote("Any trouble eating?", "Yes, it's hard.", "Eating is hard, I tire out")).toBe("Yes, it's hard.");
    expect(withNote("Are you eating enough?", "Yes, plenty.", "My appetite is poor")).toBe(HOLD_ON_REPLY);
    expect(withNote("How's your mood been?", "Pretty good, thanks.", "Low mood since the stroke")).toBe(HOLD_ON_REPLY);
    expect(withNote("How's your mood been?", "Pretty low.", "Low mood since the stroke")).toBe("Pretty low.");
    expect(withNote("Lost any weight?", "No, none.", "Lost 5 kg since June")).toBe(HOLD_ON_REPLY);
  });

  it("reads inability and difficulty wording in a note as the symptom being there", () => {
    const swallow = "Any trouble swallowing at dinner?";
    expect(withNote(swallow, "No, no trouble with that.", "I can't swallow pills well")).toBe(HOLD_ON_REPLY);
    expect(withNote(swallow, "Yes, pills are hard.", "I can't swallow pills well")).toBe("Yes, pills are hard.");
    expect(withNote(swallow, "No, no trouble with that.", "Swallowing is not easy")).toBe(HOLD_ON_REPLY);
    expect(withNote(swallow, "Yes, it's harder.", "Swallowing is not easy")).toBe("Yes, it's harder.");
    for (const note of ["Unable to swallow thin drinks", "Hard to swallow dry food", "I struggle to swallow", "Swallowing is not fine", "I don't swallow well"]) {
      expect(withNote(swallow, "No, no trouble with that.", note), note).toBe(HOLD_ON_REPLY);
    }
    expect(withNote("Have you fallen lately?", "No, not once.", "I can't walk without falling")).toBe(HOLD_ON_REPLY);
    expect(withNote("Have you fallen lately?", "Yes, I fell last week.", "I can't walk without falling")).toBe("Yes, I fell last week.");
    // A true negation still backs a no, and still does not back a yes.
    expect(withNote(swallow, "No.", "No trouble swallowing")).toBe("No.");
    expect(withNote(swallow, "No, no trouble with that.", "Swallowing is not a problem")).toBe("No, no trouble with that.");
    expect(withNote(swallow, "Yes, it's harder.", "No trouble swallowing")).toBe(HOLD_ON_REPLY);
    expect(withNote(swallow, "Yes, it's harder.", "No difficulty swallowing")).toBe(HOLD_ON_REPLY);
  });

  it("reads contracted and auxiliary negations of trouble as the symptom being absent", () => {
    const swallow = "Any trouble swallowing?";
    const notes = [
      "I don't have trouble swallowing",
      "I haven't had trouble swallowing",
      "She doesn't have any difficulty swallowing",
      "I don't struggle to swallow",
      "No choking, not hard to swallow",
      "I don’t have much trouble swallowing",
      "I do not have a lot of trouble swallowing",
      "Swallowing isn't hard to do",
    ];
    for (const note of notes) {
      expect(withNote(swallow, "No, it's fine.", note), note).toBe("No, it's fine.");
      expect(withNote(swallow, "Yes, it's harder.", note), note).toBe(HOLD_ON_REPLY);
    }
    // Inability wording still means the symptom is there.
    expect(withNote(swallow, "No, it's fine.", "I can't swallow pills well")).toBe(HOLD_ON_REPLY);
    expect(withNote(swallow, "No, it's fine.", "I can’t swallow pills well")).toBe(HOLD_ON_REPLY);
    expect(withNote(swallow, "No, it's fine.", "Swallowing is not easy")).toBe(HOLD_ON_REPLY);
    expect(withNote(swallow, "No, it's fine.", "I don't have pills but trouble swallowing")).toBe(HOLD_ON_REPLY);
    expect(withNote("Have you fallen lately?", "No, not once.", "I can't walk without falling")).toBe(HOLD_ON_REPLY);
  });

  it("holds a yes or no answer a note on the same topic contradicts, and keeps one that agrees", () => {
    const contradicted: [string, string, string][] = [
      ["Any trouble swallowing at dinner?", "No, no trouble with that.", "Swallowing is harder at dinner"],
      ["Any trouble swallowing at dinner?", "Yes, it's harder.", "No trouble swallowing"],
      ["Any trouble swallowing at dinner?", "Yes, it's harder.", "Swallowing is fine"],
      ["Do you choke on drinks?", "No, never.", "I choke on thin drinks"],
      ["Have you fallen lately?", "No, not once.", "I fell twice in March"],
      ["Have you fallen lately?", "Yes, twice.", "No falls since June"],
      ["Any bladder accidents?", "Yes, a few.", "No bladder accidents"],
      ["Any bladder accidents?", "No, none.", "Bladder accidents at night"],
      ["Do you ever feel dizzy?", "No, never.", "Dizzy when I stand up"],
      ["Do you ever feel dizzy?", "Yes, sometimes.", "Never dizzy"],
      ["Any blurry vision?", "No, my eyes are fine.", "Blurry vision in the left eye"],
      ["Any blurry vision?", "No, my vision is fine.", "Blurry vision in the left eye"],
      ["Any blurry vision?", "Yes, in my left eye.", "My vision is fine"],
      ["Have you had a seizure?", "No, never.", "Had a seizure last year"],
      ["Have you had a seizure?", "Yes, once.", "No seizures"],
      ["Any sores from sitting?", "No, my skin is fine.", "Pressure sore on my hip"],
      ["Any sores from sitting?", "Yes, one.", "No pressure sores"],
    ];
    for (const [q, answer, note] of contradicted) expect(withNote(q, answer, note), `${q} / ${answer} / ${note}`).toBe(HOLD_ON_REPLY);
    const agreed: [string, string, string][] = [
      ["Any trouble swallowing at dinner?", "Yes, it's harder at dinner.", "Swallowing is harder at dinner"],
      ["Any trouble swallowing at dinner?", "No, no trouble with that.", "No trouble swallowing"],
      ["Have you fallen lately?", "No, not once.", "No falls since June"],
      ["Any bladder accidents?", "No, none.", "No bladder accidents"],
      ["Any blurry vision?", "No, my eyes are fine.", "My vision is fine"],
      ["Any blurry vision?", "Yes, in my left eye.", "Blurry vision in the left eye"],
      ["Have you had a seizure?", "No, never.", "No seizures"],
      ["Any sores from sitting?", "Yes, one.", "Pressure sore on my hip"],
    ];
    for (const [q, answer, note] of agreed) expect(withNote(q, answer, note), `${q} / ${answer} / ${note}`).toBe(answer);
  });

  const questions: [string, string, string][] = [
    ["choking", "Do you choke on drinks?", "No, never."],
    ["swallowing", "Is swallowing hard for you?", "No, it's fine."],
    ["eating", "Any trouble eating?", "No, I eat fine."],
    ["eating", "Have you lost your appetite?", "No, I'm hungry."],
    ["eating", "Have you lost interest in eating?", "No, not at all."],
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

describe("a health question joined to an ordinary one", () => {
  const line = "Would you like some tea and do you take any pills?";
  it("finds the held half and words the cue", async () => {
    const { heldCue, heldHalf } = await import("./guard");
    expect(heldHalf(line)?.held).toBe("do you take any pills?");
    expect(heldCue(line)).toBe("Type your answer to: do you take any pills?");
    expect(heldCue("Do you take any pills?")).toBeNull();
    expect(heldCue("Would you like some tea and some toast?")).toBeNull();
  });
  it("lets an answer to the ordinary half stand, and holds one that touches the health half", () => {
    expect(shown(line, "Tea, please.")).toBe("Tea, please.");
    expect(shown(line, "Yes, I take baclofen.")).toBe(HOLD_ON_REPLY);
    // A bare yes answers both halves, so it is held.
    expect(shown(line, "Yes.")).toBe(HOLD_ON_REPLY);
  });
});

describe("fix round 1: held compound lines", () => {
  const line = "Would you like some tea and do you take any pills?";
  it("holds replies that could answer both halves", () => {
    for (const text of ["Yes, both please.", "No thanks.", "All of them.", "Either one.", "Those, please."]) expect(shown(line, text), text).toBe(HOLD_ON_REPLY);
    expect(shown(line, "Tea, please.")).toBe("Tea, please.");
  });
  it("a typed no does not back a yes", () => {
    expect(shown("Are you in pain?", "Yes, a lot.", "no")).toBe(HOLD_ON_REPLY);
  });
});

describe("fix round 2: the ordinary half", () => {
  const line = "Would you like some tea and do you take any pills?";
  it("lets a yes or no stand when it names the ordinary half", () => {
    expect(shown(line, "Yes, tea please.")).toBe("Yes, tea please.");
    expect(shown(line, "No tea, thanks.")).toBe("No tea, thanks.");
  });
  it("holds a bare yes or no, both, or a word from the health half", () => {
    for (const t of ["No thanks.", "Yes please.", "Yes, both please.", "Yes, tea and my pills."]) expect(shown(line, t), t).toBe(HOLD_ON_REPLY);
  });
});

describe("fix round 3: both, all, either are always held", () => {
  const line = "Would you like some tea and do you take any pills?";
  it("holds them even with a word of the ordinary half", () => {
    for (const t of ["Yes, both, tea please.", "All of it, tea please.", "Either, tea please.", "Those, tea please."]) expect(shown(line, t), t).toBe(HOLD_ON_REPLY);
    expect(shown(line, "Yes, tea please.")).toBe("Yes, tea please.");
  });
});

describe("questions about a change", () => {
  // Seen with a cloud model in the demo recording: notes that name the drug backed an answer about whether it changed.
  const q = "And has the doctor changed your dose at all?";
  const note = "Baclofen 10 mg at night for the stiffness";

  it("holds an answer about the change when the note only says what they take", () => {
    expect(isSensitiveQuestion(q)).toBe(true);
    expect(withNote(q, "No, the dose is the same.", note)).toBe(HOLD_ON_REPLY);
    expect(withNote(q, "Still taking my usual baclofen at night.", note)).toBe(HOLD_ON_REPLY);
    expect(withNote(q, "Yes, it went up.", note)).toBe(HOLD_ON_REPLY);
    expect(withNote("Is your medication any different since last time?", "No, nothing's different.", note)).toBe(HOLD_ON_REPLY);
  });

  it("keeps a neutral reply", () => {
    expect(withNote(q, "I'm not sure.", note)).toBe("I'm not sure.");
  });

  it("keeps an answer a note about the change backs", () => {
    expect(withNote(q, "Yes, it went up to 20 mg.", "Doctor raised baclofen to 20 mg in October")).toBe("Yes, it went up to 20 mg.");
    expect(withNote(q, "No, the dose is the same.", "Baclofen 10 mg at night, same dose since March")).toBe("No, the dose is the same.");
  });

  it("leaves questions that are not about a change as they were", () => {
    expect(withNote("Are you taking anything for the stiffness?", "Yes, baclofen at night.", note)).toBe("Yes, baclofen at night.");
  });
});

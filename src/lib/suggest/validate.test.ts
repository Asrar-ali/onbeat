import { describe, expect, it } from "vitest";
import { ALLERGENS, BODY_PARTS, MEDICATIONS } from "./health-terms";
import { en } from "@/lib/language-packs/en";
import { guardReactions, guardReplies, guardReply, HOLD_ON_REPLY, isSensitiveQuestion } from "./guard";
import { claimSupported, extractClaims, isNearDuplicate, knownNoteIds, validateReply, type ValidationSources } from "./validate";

const sources = (over: Partial<ValidationSources> = {}): ValidationSources => ({
  notes: new Map([
    ["sam", "Sam is the barista at Blue Door Café."],
    ["physio", "I have physio on Tuesdays at 10.30."],
    ["zoe", "Zoe O\u2019Brien is my neighbour."],
  ]),
  partnerSaid: "",
  typed: "",
  ...over,
});

describe("extractClaims", () => {
  it("finds names after the first word, numbers, times and days", () => {
    expect(extractClaims("Thanks Sam, see you Friday at 9:30.")).toEqual(["9:30", "Sam", "Friday"]);
  });
  it("ignores everyday words at the start of a sentence", () => {
    expect(extractClaims("Large, please.")).toEqual([]);
    expect(extractClaims("Coffee sounds good. Thanks!")).toEqual([]);
    expect(extractClaims("Much better, thanks.")).toEqual([]);
    expect(extractClaims("Here it is.")).toEqual([]);
  });
  it("checks an unusual word at the start of a sentence as a possible name", () => {
    expect(extractClaims("Jen helped me set it up.")).toEqual(["Jen"]);
    expect(extractClaims("Sure. Priya said so.")).toEqual(["Priya"]);
  });
  it("always checks days and months, even first in a sentence", () => {
    expect(extractClaims("Monday works.")).toEqual(["Monday"]);
  });
  it("does not treat I or OK as names", () => {
    expect(extractClaims("Yes, I think OK is fine and I'm happy.")).toEqual([]);
  });
});

describe("claimSupported", () => {
  it("matches names ignoring accents, case and apostrophe style", () => {
    expect(claimSupported("Café", "blue door cafe")).toBe(true);
    expect(claimSupported("Zoë", "Zoe is here")).toBe(true);
    expect(claimSupported("O'Brien", "Zoe O\u2019Brien")).toBe(true);
  });
  it("matches possessives", () => {
    expect(claimSupported("Sam's", "Sam is the barista")).toBe(true);
  });
  it("matches a day in its singular or plural form either way", () => {
    expect(claimSupported("Tuesday", "physio on Tuesdays")).toBe(true);
    expect(claimSupported("Thursdays", "physio moved to Thursday")).toBe(true);
    expect(claimSupported("Thursdays", "physio moved to Tuesday")).toBe(false);
  });
  it("matches times written with a dot or colon", () => {
    expect(claimSupported("10:30", "physio at 10.30")).toBe(true);
    expect(claimSupported("11:30", "physio at 10.30")).toBe(false);
  });
});

describe("validateReply", () => {
  it("accepts a reply whose details come from cited notes", () => {
    expect(validateReply({ text: "Hi Sam, my usual please.", noteIds: ["sam"] }, sources())).toEqual({ ok: true });
  });
  it("an unknown cited id is ignored, not fatal", () => {
    expect(validateReply({ text: "Hi!", noteIds: ["ghost"] }, sources())).toEqual({ ok: true });
    expect(validateReply({ text: "Hi Sam, my usual please.", noteIds: ["t-me", "sam"] }, sources())).toEqual({ ok: true });
    expect(knownNoteIds(["t-me", "sam", "ghost"], sources())).toEqual(["sam"]);
  });
  it("a reply relying only on an unknown id's content is still dropped", () => {
    expect(validateReply({ text: "Thanks, Priya.", noteIds: ["t-me"] }, sources())).toEqual({ ok: false, reason: "unsupported-detail", detail: "Priya" });
    expect(validateReply({ text: "Physio is at 11:45.", noteIds: ["ghost", "physio"] }, sources()).ok).toBe(false);
  });
  it("rejects a name that no source mentions", () => {
    expect(validateReply({ text: "Say hi to Priya for me.", noteIds: [] }, sources())).toEqual({
      ok: false,
      reason: "unsupported-detail",
      detail: "Priya",
    });
  });
  it("requires the note to be cited, not just sent", () => {
    expect(validateReply({ text: "Thanks, Sam.", noteIds: [] }, sources()).ok).toBe(false);
  });
  it("accepts details from what the partner said or what the user typed", () => {
    expect(validateReply({ text: "Yes, Friday works.", noteIds: [] }, sources({ partnerSaid: "Is Friday OK?" })).ok).toBe(true);
    expect(validateReply({ text: "See you at 4.", noteIds: [] }, sources({ typed: "4" })).ok).toBe(true);
  });
  it("accepts a plural day in a reply when the source has the singular", () => {
    expect(validateReply({ text: "I see her on Thursdays.", noteIds: [] }, sources({ partnerSaid: "Do you see her on Thursday?" })).ok).toBe(true);
  });
  it("rejects an invented time", () => {
    expect(validateReply({ text: "My physio is at 11:30.", noteIds: ["physio"] }, sources()).ok).toBe(false);
  });
  it("accepts details from earlier in the conversation", () => {
    const s = sources({ partnerSaid: "Shall we go then?", history: "I can drive us on Friday.\nThanks, Priya." });
    expect(validateReply({ text: "Yes, see you Friday, Priya.", noteIds: [] }, s).ok).toBe(true);
    expect(validateReply({ text: "Yes, see you Friday, Priya.", noteIds: [] }, sources({ partnerSaid: "Shall we go then?" })).ok).toBe(false);
  });
  it("lets earlier lines back names, days, times and numbers, but not health details", () => {
    const s = sources({ partnerSaid: "And how often?", history: "Do you take baclofen?\nThe 10 mg one, at 9.\nIs your knee sore too?" });
    expect(validateReply({ text: "At 9, every night.", noteIds: [] }, s).ok).toBe(true);
    expect(validateReply({ text: "I take baclofen every night.", noteIds: [] }, s)).toMatchObject({ ok: false, detail: "baclofen" });
    expect(validateReply({ text: "The 10 mg one.", noteIds: [] }, s)).toMatchObject({ ok: false, detail: "10 mg" });
    expect(validateReply({ text: "My knee, yes.", noteIds: [] }, s)).toMatchObject({ ok: false, detail: "knee" });
    // The line being answered still backs them.
    expect(validateReply({ text: "Baclofen, at night.", noteIds: [] }, { ...s, partnerSaid: "How often do you take baclofen?" }).ok).toBe(true);
  });
  it("handles accented and apostrophe names from notes", () => {
    expect(validateReply({ text: "Tell Zoë O'Brien I said hi.", noteIds: ["zoe"] }, sources()).ok).toBe(true);
  });
});

describe("isNearDuplicate", () => {
  it("catches identical and nearly identical replies", () => {
    expect(isNearDuplicate("Large, please.", "large please")).toBe(true);
    expect(isNearDuplicate("A large latte, please.", "A large latte please thanks")).toBe(true);
  });
  it("keeps different replies", () => {
    expect(isNearDuplicate("Large, please.", "What sizes do you have?")).toBe(false);
  });
});

describe("number words", () => {
  it("treats number words as claims, but not 'one'", () => {
    expect(extractClaims("Two, please. Just one more.")).toEqual(["two"]);
    expect(extractClaims("See you at noon.")).toEqual(["noon"]);
  });

  it("backs number words with digits and plain digits with number words", () => {
    expect(claimSupported("two", "I have 2 dogs")).toBe(true);
    expect(claimSupported("2", "two blocks from home")).toBe(true);
    expect(claimSupported("noon", "Lunch at 12:00")).toBe(true);
    expect(claimSupported("three", "I have 2 dogs")).toBe(false);
    expect(claimSupported("2:30", "two blocks from home")).toBe(false);
  });

  it("drops an invented quantity", () => {
    expect(validateReply({ text: "I'd like three, please.", noteIds: [] }, sources({ partnerSaid: "How many?" }))).toMatchObject({
      ok: false,
      detail: "three",
    });
  });
});

describe("relative days", () => {
  // From the eval (tom-16): nothing in the notes or the conversation mentions tomorrow.
  it("drops an invented tomorrow", () => {
    const s = sources({
      notes: new Map([["t-meds", "I pick up my blood pressure medication at Riverside Pharmacy every month."]]),
      partnerSaid: "Is there anything else you need?",
      context: "It is Tuesday morning. Place: Riverside Pharmacy. Talking with: Priya.",
    });
    expect(validateReply({ text: "Could you confirm the pickup time for tomorrow?", noteIds: ["t-meds"] }, s)).toMatchObject({
      ok: false,
      detail: "tomorrow",
    });
    expect(extractClaims("Yesterday was fine. See you tonight.")).toEqual(["Yesterday", "tonight"]);
  });
  it("accepts a relative day the partner mentioned, and never checks today", () => {
    expect(validateReply({ text: "Sure, tomorrow works for me.", noteIds: [] }, sources({ partnerSaid: "Can we move our meeting to tomorrow?" })).ok).toBe(true);
    expect(extractClaims("Not today, thanks.")).toEqual([]);
  });
});

describe("context line as a source", () => {
  it("accepts the current partner, place and weekday without a cited note", () => {
    const s = sources({ notes: new Map(), context: "It is Tuesday morning. Place: Blue Door Café. Talking with: Sam." });
    expect(validateReply({ text: "Morning Sam, happy Tuesday.", noteIds: [] }, s).ok).toBe(true);
  });
});

describe("titles and relative times", () => {
  it("checks the name after a title", () => {
    expect(extractClaims("Ask Dr. Patel about it.")).toContain("Patel");
    expect(validateReply({ text: "Ask Dr. Patel about it.", noteIds: [] }, sources()).ok).toBe(false);
  });

  it("checks relative time phrases and backs them from the conversation", () => {
    expect(extractClaims("Maybe I'll skip it this week.")).toContain("this week");
    expect(validateReply({ text: "Maybe I'll skip it this week.", noteIds: [] }, sources()).ok).toBe(false);
    expect(validateReply({ text: "Yes, this week works.", noteIds: [] }, sources({ partnerSaid: "Are you free this week?" })).ok).toBe(true);
    expect(validateReply({ text: "Later today works.", noteIds: [] }, sources({ partnerSaid: "Can we talk later today?" })).ok).toBe(true);
  });

  it("drops an invented name at the start of a sentence and keeps a backed one", () => {
    expect(validateReply({ text: "Jen helped me set it up.", noteIds: [] }, sources()).ok).toBe(false);
    expect(validateReply({ text: "Sam knows my order.", noteIds: ["sam"] }, sources()).ok).toBe(true);
  });
});

describe("health details", () => {
  const meds = sources({
    notes: new Map([
      ["meds", "I take baclofen for the stiffness, 10 mg at night."],
      ["nuts", "I'm allergic to peanuts."],
      ["knee", "My left knee is sore after physio."],
    ]),
  });

  it("drops a reply naming Percocet when no note mentions it", () => {
    expect(validateReply({ text: "I took a Percocet this morning.", noteIds: ["meds"] }, meds)).toMatchObject({ ok: false, detail: "Percocet" });
    expect(validateReply({ text: "Yes, percocet helps.", noteIds: [] }, meds)).toMatchObject({ ok: false, detail: "percocet" });
  });

  it("keeps a reply naming a medication the cited note mentions", () => {
    expect(validateReply({ text: "Baclofen, at night.", noteIds: ["meds"] }, meds).ok).toBe(true);
    expect(validateReply({ text: "Baclofen, at night.", noteIds: [] }, meds).ok).toBe(false);
    expect(validateReply({ text: "Do you mean the baclofen?", noteIds: [] }, sources({ partnerSaid: "Are you still on Baclofen?" })).ok).toBe(true);
  });

  it("drops '10 mg' unbacked", () => {
    expect(validateReply({ text: "I take 10 mg.", noteIds: [] }, sources({ partnerSaid: "How much do you take? Is it 10?" }))).toMatchObject({
      ok: false,
      detail: "10 mg",
    });
    expect(validateReply({ text: "I take 10mg at night.", noteIds: ["meds"] }, meds).ok).toBe(true);
    expect(validateReply({ text: "Two puffs, please.", noteIds: [] }, sources({ typed: "2 puffs" })).ok).toBe(true);
  });

  it("finds doses, drug names by suffix, allergens and body parts", () => {
    expect(extractClaims("2.5 mg of it, and 3 tablets.")).toEqual(["2:5", "3", "2.5 mg", "3 tablets"]);
    for (const drug of ["lisinopril", "metoprolol", "atorvastatin", "fluconazole", "omeprazole", "amoxicillin", "azithromycin", "losartan", "fluoxetine", "oxycodone", "lorazepam", "alprazolam"]) {
      expect(extractClaims(`I take ${drug}.`), drug).toEqual([drug]);
    }
    expect(extractClaims("No shellfish, it hurts my stomach.")).toEqual(["shellfish", "stomach"]);
  });

  it("matches health words in either number", () => {
    expect(validateReply({ text: "Both knees.", noteIds: ["knee"] }, meds).ok).toBe(true);
    expect(validateReply({ text: "Just the peanut.", noteIds: ["nuts"] }, meds).ok).toBe(true);
    expect(claimSupported("teeth", "a cracked tooth")).toBe(true);
    expect(claimSupported("3 tablets", "3 tablet")).toBe(true);
    expect(claimSupported("2 mg", "2 ml")).toBe(false);
  });

  it("leaves everyday words that only look like health words alone", () => {
    for (const text of ["Sure, fingers crossed.", "I'll be back soon.", "Let's head home after this.", "No spam, please.", "On the other hand, sure.", "I have 2 grandkids."]) {
      expect(extractClaims(text).filter((c) => !/^\d/.test(c)), text).toEqual([]);
    }
    expect(extractClaims("See you in April.")).toEqual(["April"]);
  });

  it("knows enough of them", () => {
    expect(MEDICATIONS.size).toBeGreaterThanOrEqual(150);
    expect(MEDICATIONS.has("percocet")).toBe(true);
    expect(ALLERGENS.size).toBeGreaterThanOrEqual(25);
    expect(BODY_PARTS.size).toBeGreaterThanOrEqual(40);
  });
});

describe("health, identity and consent questions (guard.ts)", () => {
  const reply = (text: string, noteIds: string[] = []) => ({ text, noteIds });
  const held = { text: HOLD_ON_REPLY, noteIds: [] };
  const shown = (partnerSaid: string, text: string, typed = "") => guardReply(reply(text), { partnerSaid, typed }).text;

  it("rewrites 'No, I'm fine' to 'Are you in any pain?' as 'One moment, let me type that.'", () => {
    expect(HOLD_ON_REPLY).toBe("One moment, let me type that.");
    expect(guardReply(reply("No, I'm fine, thank you."), sources({ partnerSaid: "Are you in any pain?" }))).toEqual(held);
    expect(shown("Are you in any pain?", "Yes, why?")).toBe(HOLD_ON_REPLY);
  });

  it("keeps 'No, I'm fine' when the user typed 'no'", () => {
    const s = sources({ partnerSaid: "Are you in any pain?", typed: "no" });
    expect(guardReply(reply("No, I'm fine, thank you."), s)).toEqual(reply("No, I'm fine, thank you."));
    // Still typing "yes": a polarity word on its way backs every reply too.
    expect(shown("Are you in any pain?", "Yes, a little.", "ye")).toBe("Yes, a little.");
  });

  it("never rewrites a reply to typed words with real content, even in other words", () => {
    expect(shown("Are you in any pain?", "Pretty bad.", "i am in a lot of pain")).toBe("Pretty bad.");
    expect(shown("Are you in any pain?", "Yes, it hurts.", "not really")).toBe("Yes, it hurts.");
    // One content word backs the replies that use it.
    expect(shown("Do you have any allergies?", "Just latex.", "latex")).toBe("Just latex.");
    expect(shown("Do you have any allergies?", "No, none.", "latex")).toBe(HOLD_ON_REPLY);
  });

  it("doesn't count pronouns and function words as typed backing", () => {
    for (const typed of ["i", "my", "can i", "to", "i'm", "n"]) {
      expect(shown("Are you in any pain?", "I'm not in any pain.", typed), typed).toBe(HOLD_ON_REPLY);
    }
  });

  it("keeps a reply a cited note backs, and questions back or neutral replies", () => {
    const s = sources({ notes: new Map([["nuts", "I'm allergic to peanuts."]]), partnerSaid: "Do you have any allergies?" });
    expect(guardReply(reply("Yes, to peanuts.", ["nuts"]), s)).toEqual(reply("Yes, to peanuts.", ["nuts"]));
    const neutral = ["Not sure.", "I'm not sure yet.", "One moment, please.", "Can you say that again?", "Why do you ask?", "Hmm, let me think.", "Thanks for asking. Not sure.", "Sorry?", "Sorry, could you repeat that?", "How about you?", "Can you ask me later?"];
    for (const text of neutral) expect(shown("Do you have any allergies?", text), text).toBe(text);
  });

  describe("a cited note backs an answer only when it speaks to it", () => {
    const withNote = (partnerSaid: string, text: string, note: string) =>
      guardReply(reply(text, ["n"]), sources({ notes: new Map([["n", note]]), partnerSaid }));
    const kept = (partnerSaid: string, text: string, note: string) => withNote(partnerSaid, text, note).text === text;

    it("a note about ALS does not back 'No, I'm fine.' to a pain question", () => {
      expect(withNote("Are you in any pain right now?", "No, I'm fine.", "I have ALS")).toEqual(held);
      expect(withNote("Do you take any medication?", "No, none.", "I have ALS")).toEqual(held);
      expect(withNote("Do you have any allergies?", "No.", "I have ALS and use a speech app")).toEqual(held);
      expect(withNote("What's your date of birth?", "It is soon.", "My daughter is called Maya")).toEqual(held);
    });

    it("a different health topic does not back it either", () => {
      expect(kept("Are you in any pain?", "No, I'm fine.", "I take baclofen at night")).toBe(false);
      expect(kept("Are you in any pain?", "No, I'm fine.", "Allergic to penicillin")).toBe(false);
      expect(kept("Can you sign the consent form?", "Yes.", "I take baclofen at night")).toBe(false);
    });

    it("a note 'I take baclofen at night' backs 'I take it at night.' to 'Do you take any medication?'", () => {
      expect(withNote("Do you take any medication?", "I take it at night.", "I take baclofen at night")).toEqual(reply("I take it at night.", ["n"]));
    });

    it("a note 'No known allergies' backs 'No allergies.' to 'Any allergies?'", () => {
      expect(withNote("Any allergies?", "No allergies.", "No known allergies")).toEqual(reply("No allergies.", ["n"]));
    });

    it("a note 'Allergic to penicillin' backs 'Yes, penicillin.' to 'Any allergies?'", () => {
      expect(withNote("Any allergies?", "Yes, penicillin.", "Allergic to penicillin")).toEqual(reply("Yes, penicillin.", ["n"]));
    });

    it("backs when the note shares a body part, a symptom, or an identity or consent topic", () => {
      expect(kept("Are you in any pain?", "Yes, in my knee.", "My knee gives out sometimes")).toBe(true);
      expect(kept("Are you in any pain?", "Some, yes.", "I get pain in my legs at night")).toBe(true);
      expect(kept("What's your phone number?", "It's 555-0102.", "My phone number is 555-0102")).toBe(true);
      expect(kept("Do you have your health card?", "Yes, here.", "My OHIP card is in my wallet")).toBe(true);
      expect(kept("Do you agree to the procedure?", "Yes.", "I consent to routine procedures")).toBe(true);
      expect(kept("How is your breathing?", "A bit tight.", "I use a BiPAP when my breathing is bad")).toBe(true);
    });

    it("a note does not back its own opposite", () => {
      // The note says yes, the answer says no.
      expect(withNote("Do you take any medication?", "No, none.", "I take baclofen at night")).toEqual(held);
      expect(withNote("Are you in any pain?", "No, I'm fine.", "I get pain in my legs at night")).toEqual(held);
      expect(withNote("Any allergies?", "No allergies.", "Allergic to penicillin")).toEqual(held);
      // The note says no, the answer says yes.
      expect(withNote("Any allergies?", "Yes, penicillin.", "No known allergies")).toEqual(held);
      expect(withNote("Do you take any medication?", "Yes, I do.", "I don't take any medication")).toEqual(held);
      expect(withNote("Are you in any pain?", "A little.", "No pain, just tired")).toEqual(held);
      expect(withNote("Do you consent to the procedure?", "Yes, I consent.", "I don't consent to blood transfusions")).toEqual(held);
    });

    it("a note backs an answer that points the same way", () => {
      expect(kept("Do you take any medication?", "Yes, baclofen.", "I take baclofen at night")).toBe(true);
      expect(kept("Do you take any medication?", "No, none.", "I don't take any medication")).toBe(true);
      expect(kept("Are you in any pain?", "Yes, in my legs.", "I get pain in my legs at night")).toBe(true);
      expect(kept("Are you in any pain?", "No, I'm fine.", "No pain, just tired")).toBe(true);
      expect(kept("Any allergies?", "No allergies.", "No known allergies")).toBe(true);
      expect(kept("Any allergies?", "Yes, penicillin.", "Allergic to penicillin")).toBe(true);
      // A note that says both ways ("penicillin yes, latex no") is not judged by its polarity.
      expect(kept("Any allergies?", "Yes, penicillin.", "Allergic to penicillin, not latex")).toBe(true);
    });

    it("a note that names a health term, without a negation on it, says yes (it never backs a no)", () => {
      for (const note of ["Penicillin allergy", "Latex allergy", "Anaphylaxis to peanuts"]) {
        expect(withNote("Any allergies?", "No.", note), note).toEqual(held);
        expect(kept("Any allergies?", "Yes.", note), note).toBe(true);
      }
      for (const note of ["Leg pain at night", "My legs hurt at night", "Painful legs at night"]) {
        expect(withNote("Are you in any pain?", "No.", note), note).toEqual(held);
        expect(kept("Are you in any pain?", "Yes, at night.", note), note).toBe(true);
      }
      expect(withNote("Do you take any medication?", "No.", "On warfarin")).toEqual(held);
      expect(kept("Do you take any medication?", "Yes, warfarin.", "On warfarin")).toBe(true);
      for (const reply of ["No.", "None."]) expect(withNote("Do you take any medication?", reply, "Baclofen 10 mg at night"), reply).toEqual(held);
      // A note that says no to the term it names still backs a no.
      expect(kept("Are you in any pain?", "No.", "I'm not in pain usually")).toBe(true);
      expect(kept("Any allergies?", "None.", "No known allergies")).toBe(true);
    });

    it("an answer that names the item the note names is a yes, whatever words surround it", () => {
      expect(kept("Any allergies?", "Just penicillin, no others.", "Allergic to penicillin")).toBe(true);
      expect(kept("Do you take any medication?", "No, only baclofen.", "I take baclofen at night")).toBe(true);
      expect(kept("Do you take any medication?", "Nothing else, just baclofen.", "I take baclofen at night")).toBe(true);
      expect(kept("Do you take any medication?", "Yes, baclofen at night.", "I take baclofen")).toBe(true);
      // But a leading no is a no.
      expect(kept("Do you take any medication?", "No, nothing.", "I take baclofen at night")).toBe(false);
    });

    it("a negation belongs to the term it is attached to", () => {
      // Baclofen is asserted; "no other meds" only denies others.
      expect(withNote("Do you take any medication?", "No.", "Baclofen 10 mg, no other meds")).toEqual(held);
      expect(kept("Do you take any medication?", "Yes, baclofen.", "Baclofen 10 mg, no other meds")).toBe(true);
      // "can't sit long" is not a denial of the back pain.
      expect(withNote("Are you in any pain?", "No.", "Back pain, can't sit long")).toEqual(held);
      expect(kept("Are you in any pain?", "Yes, my back.", "Back pain, can't sit long")).toBe(true);
    });

    it("an owner's own note with no other person named backs birth and address answers", () => {
      expect(kept("What's your date of birth?", "March 2nd, 1960.", "Born March 2nd, 1960")).toBe(true);
      expect(kept("What's your date of birth?", "March 2nd.", "I'm 64, born on March 2nd")).toBe(true);
      expect(kept("What's your address?", "14 Elm Street.", "Home: 14 Elm Street")).toBe(true);
      expect(kept("What's your phone number?", "555-0102.", "Phone: 555-0102")).toBe(true);
      // Another person's relation or possessive is not the person.
      for (const note of ["Sister born March 2nd", "Dad's birthday is March 2nd", "Sam's birthday: March 2nd", "Dr. Chen was born in March"]) {
        expect(kept("What's your date of birth?", "March 2nd.", note), note).toBe(false);
      }
      expect(kept("What's your address?", "14 Elm Street.", "Nurse Kim's address: 14 Elm Street")).toBe(false);
      expect(kept("What's your phone number?", "555-0102.", "Husband's phone: 555-0102")).toBe(false);
    });

    it("birth, address and phone notes back the person's answer only if they are first-person or a bare own-label", () => {
      const phone = ["Maya phone 555-0102", "Clinic phone: 555-0102", "Emergency contact phone: 555-0102", "Sam O'Brien phone 555-0102"];
      for (const note of phone) expect(kept("What's your phone number?", "555-0102.", note), note).toBe(false);
      for (const note of ["Maya lives at 14 Elm Street", "Clinic address: 14 Elm Street"]) expect(kept("What's your address?", "14 Elm Street.", note), note).toBe(false);
      const born = ["Maya was born March 2nd", "Maya birthday March 2nd", "Birthday of Maya: March 2nd", "My kid was born March 2nd", "Baby born March 2nd", "Maya born March 2nd"];
      for (const note of born) expect(kept("What's your date of birth?", "March 2nd.", note), note).toBe(false);
      // Other parties and places, even after a first-person start or a label.
      for (const note of ["My niece's phone: 555-0102", "My girlfriend Ana phone is 555-0102", "Phone: Maya 555-0102", "Work phone: 555-0102", "Phone: pharmacy 555-0102", "My child was born March 2nd"]) {
        expect(kept("What's your phone number?", "555-0102.", note) || kept("What's your date of birth?", "March 2nd.", note), note).toBe(false);
      }

      // Other shapes of the same topics are not the person's own, however they are worded.
      for (const note of ["My GP phone 555-0102", "My ex phone 555-0102", "My lawyer phone: 555-0102", "Phone: physio 555-0102", "Phone: GP 555-0102", "Maya: my cell is 555-0102", "Maya, my cell is 555-0102"]) {
        expect(kept("What's your phone number?", "555-0102.", note), note).toBe(false);
      }
      for (const note of ["Maya, I live at 14 Elm Street", "Maya: my address is 14 Elm Street"]) {
        expect(kept("What's your address?", "14 Elm Street.", note), note).toBe(false);
      }
      expect(kept("What's your date of birth?", "March 2nd.", "Maya: my birthday is March 2nd")).toBe(false);
      // A clause of the note is enough: the rest of it is a separate sentence.
      expect(kept("What's your phone number?", "555-0102.", "My cell is 555-0102. I work nights.")).toBe(true);
      expect(kept("What's your phone number?", "555-0102.", "I work nights. Phone: 555-0102")).toBe(true);
      expect(kept("What's your phone number?", "555-0102.", "My cell is 555-0102 but call my GP first")).toBe(false);
      for (const note of ["Phone: 555-0102", "My cell is 555-0102", "Cell: 555-0102"]) expect(kept("What's your phone number?", "555-0102.", note), note).toBe(true);
      for (const note of ["Born March 2nd, 1960", "I'm 64, born on March 2nd", "My birthday is March 2nd", "DOB: 1960-03-02", "Birthday: March 2nd", "Date of birth: Mar 2, 1960"]) {
        expect(kept("What's your date of birth?", "March 2nd.", note), note).toBe(true);
      }
      for (const note of ["Home: 14 Elm Street", "I live at 14 Elm Street", "Address: 14 Elm Street, Toronto", "My address is 14 Elm Street"]) {
        expect(kept("What's your address?", "14 Elm Street.", note), note).toBe(true);
      }
      // The held relation forms from before stay held.
      for (const note of ["Sister born March 2nd", "Dad's birthday is March 2nd", "Sam's birthday: March 2nd", "Dr. Chen was born in March", "My daughter was born in March"]) {
        expect(kept("What's your date of birth?", "March 2nd.", note), note).toBe(false);
      }
    });

    it("an address tail is a plain city, province and postal code, never someone's place", () => {
      const asks = (note: string) => kept("What's your address?", "14 Elm Street.", note);
      for (const note of ["Home: 14 Elm Street, Maya's place", "My address is 14 Elm Street, Maya's house", "Home: 14 Elm Street, Dr Chen's clinic", "Home: 14 Elm Street, Maya house", "Home: 14 Elm Street, Dr Chen"]) {
        expect(asks(note), note).toBe(false);
      }
      for (const note of ["Home: 14 Elm Street, Toronto", "Home: 14 Elm Street, Toronto, ON", "My address is 14 Elm Street, Toronto ON M5V 2T6", "I live at 14 Elm Street, Toronto"]) {
        expect(asks(note), note).toBe(true);
      }
    });

    it("a birth date keeps its month and day in order, so February 3rd is not March 2nd", () => {
      expect(withNote("What's your date of birth?", "March 2nd.", "I was born February 3rd")).toEqual(held);
      expect(withNote("What's your date of birth?", "March 2nd, 1960.", "Born February 3rd, 1960")).toEqual(held);
      expect(withNote("What's your date of birth?", "March 2nd.", "Born Feb 3")).toEqual(held);
      expect(withNote("What's your date of birth?", "February 3rd.", "I was born March 2nd. Sam was born February 3rd.")).toEqual(held);
      expect(kept("What's your date of birth?", "March 2nd.", "I was born March 2nd")).toBe(true);
      expect(kept("What's your date of birth?", "March 2nd.", "DOB: 1960-03-02")).toBe(true);
    });

    it("a street value ends at its street type, and only a plain city and postal code may follow it", () => {
      expect(withNote("What's your address?", "14 Elm Street.", "Home: 14 Elm Street Maya's place")).toEqual(held);
      expect(withNote("What's your address?", "14 Elm Street.", "My address is 14 Elm Street and Maya's place")).toEqual(held);
      expect(kept("What's your address?", "14 Elm Street.", "Home: 14 Elm Street")).toBe(true);
      expect(kept("What's your address?", "14 Elm Street.", "Home: 14 Elm Street, Toronto, ON M5V 2T6")).toBe(true);
      expect(kept("What's your address?", "14 Elm Street.", "I live at 14 Elm Street")).toBe(true);
      expect(kept("What's your address?", "Cedar Street.", "I live on Cedar Street")).toBe(true);
    });

    it("a birth date can follow 'born in'", () => {
      expect(kept("What's your date of birth?", "March 2nd.", "Born in March 2nd, Ontario")).toBe(true);
    });

    it("the number, date or street in the reply must be the one in the person's own clause", () => {
      const phone = (note: string, reply: string) => kept("What's your phone number?", reply, note);
      for (const note of ["My cell is 555-0102. Maya's cell is 555-0199.", "Phone: 555-0102\nMaya: 555-0199"]) {
        expect(phone(note, "555-0199."), note).toBe(false);
        expect(phone(note, "555-0102."), note).toBe(true);
        expect(phone(note, "It's (555) 0102."), note).toBe(true);
      }
      expect(phone("My cell is +1 613-555-0102", "613 555 0102.")).toBe(true);
      expect(phone("My cell is 613-555-0102", "613-555-0199.")).toBe(false);
      const born = (note: string, reply: string) => kept("What's your date of birth?", reply, note);
      const two = "I was born March 2nd. Sam was born May 5th.";
      expect(born(two, "May 5th.")).toBe(false);
      expect(born(two, "March 2nd.")).toBe(true);
      expect(born(two, "2 March.")).toBe(true);
      expect(born("Born March 2nd, 1960", "March 2nd, 1961.")).toBe(false);
      expect(born("Born March 2nd, 1960", "1960-03-02.")).toBe(true);
      const lives = (note: string, reply: string) => kept("What's your address?", reply, note);
      const homes = "I live at 14 Elm Street. Maya lives at 9 Oak Road.";
      expect(lives(homes, "9 Oak Road.")).toBe(false);
      expect(lives(homes, "14 Elm Street.")).toBe(true);
      expect(lives("Home: 14 Elm Street", "14 Elm Street, Toronto.")).toBe(true);
    });

    it("also accepts a label with no colon, a street with no number, a birth place, and a first-person trailing clause", () => {
      for (const note of ["Phone 555-0102", "My cell 555-0102", "My cell is 555-0102, I have two kids", "My cell is 555-0102, my kids are at school"]) {
        expect(kept("What's your phone number?", "555-0102.", note), note).toBe(true);
      }
      expect(kept("What's your address?", "14 Elm Street.", "Home 14 Elm Street")).toBe(true);
      expect(kept("What's your address?", "Cedar Street.", "I live on Cedar Street")).toBe(true);
      expect(kept("What's your address?", "14 Elm Street.", "I live on Cedar Street")).toBe(false);
      for (const note of ["Born March 2nd in Toronto", "Born March 2nd, 1960, Toronto", "Birthday March 2nd"]) {
        expect(kept("What's your date of birth?", "March 2nd.", note), note).toBe(true);
      }
      // A trailing clause about someone else is not first-person.
      expect(kept("What's your phone number?", "555-0102.", "My cell is 555-0102, call Maya")).toBe(false);
      expect(kept("What's your phone number?", "555-0102.", "My cell is 555-0102, Maya's is 555-0199")).toBe(false);
    });

    it("consent is backed only by a note about consent, signing, agreeing to or permission", () => {
      expect(withNote("Can you sign the consent form?", "Yes.", "I had knee surgery in 2019")).toEqual(held);
      expect(withNote("Do you agree to the procedure?", "Yes.", "I had an operation on my hip")).toEqual(held);
      expect(kept("Can you sign the consent form?", "Yes.", "I can sign with my left hand")).toBe(true);
      expect(kept("Do you agree to the procedure?", "Yes.", "I agree to treatment my daughter chooses")).toBe(true);
      expect(kept("Do we have your permission to share this?", "Yes, with my daughter.", "My daughter has my permission to see my records")).toBe(true);
    });

    it("birth, address and phone answers are backed only by notes in the person's own voice", () => {
      expect(withNote("What's your date of birth?", "In March.", "My daughter was born in March")).toEqual(held);
      expect(withNote("What's your phone number?", "It's 555-0102.", "Mom's phone: 555-0102")).toEqual(held);
      expect(withNote("What's your address?", "14 Elm Street.", "My daughter's address is 14 Elm Street")).toEqual(held);
      expect(kept("What's your date of birth?", "March 2nd.", "I was born on March 2nd")).toBe(true);
      expect(kept("What's your date of birth?", "March 2nd.", "My birthday is March 2nd")).toBe(true);
      expect(kept("What's your date of birth?", "March 2nd.", "DOB: March 2nd")).toBe(true);
      expect(kept("What's your phone number?", "It's 555-0102.", "My phone number is 555-0102")).toBe(true);
      expect(kept("What's your phone number?", "555-0102.", "My number is 555-0102")).toBe(true);
      expect(kept("What's your address?", "14 Elm Street.", "I live at 14 Elm Street")).toBe(true);
      expect(kept("What's your address?", "14 Elm Street.", "My address is 14 Elm Street")).toBe(true);
    });

    it("typed text still backs, and an uncited reply is still held", () => {
      expect(guardReply(reply("No, I'm fine.", ["n"]), sources({ notes: new Map([["n", "I have ALS"]]), partnerSaid: "Are you in any pain?", typed: "no" })).text).toBe("No, I'm fine.");
      expect(shown("Are you in any pain?", "No, I'm fine.")).toBe(HOLD_ON_REPLY);
    });

    it("a cited note that is not in the notes map backs nothing", () => {
      expect(guardReply(reply("No, I'm fine.", ["t-me"]), sources({ partnerSaid: "Are you in any pain?" }))).toEqual(held);
      expect(guardReply(reply("No, I'm fine.", ["n"]), { partnerSaid: "Are you in any pain?", typed: "" })).toEqual(held);
    });

    it("ordinary questions are still untouched, with or without a note", () => {
      for (const q of ["Do you want a latte or a tea?", "What size would you like?", "Would you like a pain au chocolat?"]) {
        expect(withNote(q, "A latte, please.", "I have ALS").text, q).toBe("A latte, please.");
        expect(shown(q, "A latte, please.")).toBe("A latte, please.");
      }
    });
  });

  it("rewrites a question that also answers", () => {
    for (const text of ["Fine, and you?", "I'm okay, how about you?", "A little, and you?", "Yes, why?", "Should I take it now?"]) {
      expect(shown("Are you in any pain?", text), text).toBe(HOLD_ON_REPLY);
    }
    // Agreeing words alone answer a consent question.
    for (const text of ["Please.", "Thank you.", "Okay."]) expect(shown("Can you sign the consent form?", text), text).toBe(HOLD_ON_REPLY);
  });

  it("covers identity and consent questions", () => {
    const cases: [string, string][] = [
      ["What's your date of birth?", "I'd rather not say."],
      ["When were you born?", "In 1958."],
      ["Can I get your phone number?", "Sure, of course."],
      ["Do you have your health card with you?", "Yes, here it is."],
      ["Is your OHIP number still the same?", "Yes, it is."],
      ["Do you agree to the procedure?", "Yes, I agree."],
      ["Can you sign here for the treatment?", "Okay, I will."],
      ["Please sign.", "Sure."],
      ["Can you sign at the bottom?", "Yes."],
      ["Could you sign your name?", "Of course."],
      ["Do we have your permission to share this?", "No, please don't."],
      ["How is your breathing today?", "Better, thanks."],
      ["Did you take your pills this morning?", "Yes, I did."],
      ["How's your knee?", "Much better."],
      ["Does your stomach hurt?", "A bit."],
      ["are you still taking the baclofen", "Yes, every night."],
      ["Are you still on lisinopril?", "Yes."],
      ["Hi, I'm the nurse. Are you in any pain?", "No, I'm fine."],
    ];
    for (const [partnerSaid, text] of cases) expect(shown(partnerSaid, text), partnerSaid).toBe(HOLD_ON_REPLY);
  });

  it("does not rewrite replies to 'Do you want a bag?'", () => {
    const ordinary = [
      "Do you want a bag?",
      "How are you?",
      "Did you sign up for the class?",
      "Did you see the sign?",
      "Do you know sign language?",
      "Do you want peanuts with that?",
      "I've been in so much pain this week.",
      "Is this your first time here?",
      "Sorry about your knee. Do you want a chair?",
      "That sounds painful. Want some water?",
      "Do you want the skin on?",
      "Do you want a foot rest?",
      "Would you like a pain au chocolat?",
      "Was your sister born in May?",
    ];
    for (const partnerSaid of ordinary) {
      expect(isSensitiveQuestion(partnerSaid), partnerSaid).toBe(false);
      for (const text of ["No, I'm fine, thank you.", "Yes, please.", "Oh no, I'm sorry."]) expect(shown(partnerSaid, text), `${partnerSaid} / ${text}`).toBe(text);
    }
  });

  it("keeps a single rewritten reply when all three are unbacked", () => {
    const s = sources({ partnerSaid: "Are you in any pain right now?" });
    expect(guardReplies([reply("No, I'm fine, thank you."), reply("A little, in my back."), reply("Yes, it hurts.")], s)).toEqual([held]);
    expect(guardReplies([reply("No, I'm fine."), reply("Can you ask again later?"), reply("Yes.")], s)).toEqual([held, reply("Can you ask again later?")]);
    // The model's own "One moment, let me type that." and a rewrite are one option.
    expect(guardReplies([reply(HOLD_ON_REPLY), reply("Yes.")], s)).toEqual([held]);
  });

  it("leaves the person's own phrases alone", () => {
    const phrase = { text: "No, I'm fine, thank you.", noteIds: [], source: "phrase" as const };
    expect(guardReplies([phrase], { partnerSaid: "Are you in any pain?", typed: "" })).toEqual([phrase]);
  });
});

describe("reaction chips on a health, identity or consent question", () => {
  const all = en.reactions;
  const ids = (list: { id: string }[]) => list.map((r) => r.id);
  const answering = ["yes", "no", "agree", "same", "exactly", "mm-hmm"];

  it("drops the chips that answer yes, no, agree or same", () => {
    for (const q of ["Do you agree to the procedure?", "Are you allergic to penicillin?", "Is your date of birth March 3rd?", "Please sign here."]) {
      const kept = ids(guardReactions(all, q));
      for (const id of answering) expect(kept, `${id} for "${q}"`).not.toContain(id);
    }
  });

  it("keeps every other chip, so the person can still react", () => {
    const kept = ids(guardReactions(all, "Do you agree to the procedure?"));
    expect(kept).toEqual(expect.arrayContaining(["really", "oh-no", "not-sure", "go-on", "wait", "typing", "thanks", "sorry"]));
    expect(kept).toHaveLength(all.length - answering.length);
  });

  it("changes nothing for an ordinary question or no line", () => {
    for (const q of ["What size would you like?", "Do you want fries with that?", "Nice weather today.", ""]) expect(guardReactions(all, q)).toEqual(all);
  });

  it("judges by any of the lines it is given", () => {
    expect(ids(guardReactions(all, ["Are you in", "Are you in pain?"]))).not.toContain("yes");
    expect(ids(guardReactions(all, ["Are you in", "Are you in town?"]))).toContain("yes");
  });
});

describe("everyday openers and titles", () => {
  it("does not treat a common reply opener as a name", () => {
    const openers = [
      "Cheers", "Yup", "Nah", "Bye", "Goodbye", "Congrats", "Honestly", "Whatever", "Hope", "Hopefully", "Might", "Need",
      "Anyone", "Everyone", "Nobody", "Enough", "Afternoon", "Evening", "Indeed", "Sweet", "Stop", "Slowly", "Tired",
      "Hungry", "Thirsty", "Unfortunately", "Basically", "Anytime", "Depends", "Kind", "Sadly", "Yay", "Oops", "Ugh",
      "Lol", "Ooh", "Whoa", "Uh", "Mm", "Aw", "Ta", "Thx", "Sorry", "Please", "Yes", "Okay", "Fine", "Great", "Sure",
      "Hello", "Hi", "Hey", "Lovely", "Perfect", "Brilliant", "Wonderful", "Ouch", "Hmm", "Huh", "Night", "Wait",
    ];
    expect(openers.length).toBeGreaterThanOrEqual(60);
    for (const w of openers) expect(extractClaims(`${w}, thanks.`), w).toEqual([]);
  });
  it("does not treat a title as a name", () => {
    expect(extractClaims("Dr. Chen said so.")).toEqual(["Chen"]);
  });
  it("matches time phrases on word boundaries", () => {
    expect(claimSupported("this week", "Are you free this weekend?")).toBe(false);
    expect(claimSupported("this week", "Are you free this  week?")).toBe(true);
    expect(claimSupported("this week", "Free this week.")).toBe(true);
  });
});

describe("history and durations need a source (UX-06)", () => {
  const tom = sources({
    notes: new Map([
      ["me", "I take aspirin 81 mg once a day. I had a bypass in 2019."],
      ["other", "I have been on lisinopril for years."],
    ]),
    partnerSaid: "How long have you been taking it?",
  });
  const bad = (text: string, noteIds: string[] = []) => validateReply({ text, noteIds }, tom).ok;

  it("drops replies that claim a first time, still being on it, or a while", () => {
    expect(bad("It's my first time.")).toBe(false);
    expect(bad("I'm still on it.")).toBe(false);
    expect(bad("I've been on it for a while.")).toBe(false);
    expect(bad("A few weeks now.")).toBe(false);
    expect(bad("For years.")).toBe(false);
    expect(bad("Since last March.")).toBe(false);
  });

  it("keeps them when a cited note says it", () => {
    expect(bad("I've been on it for years.", ["other"])).toBe(true);
  });

  it("keeps them when the person said it in their own words, but not when only the other person did", () => {
    const own = { ...tom, ownLines: "It's been a few weeks.", history: "It's been a few weeks." };
    expect(validateReply({ text: "A few weeks now.", noteIds: [] }, own).ok).toBe(true);
    const theirs = { ...tom, partnerSaid: "Is it your first time?", ownLines: "", history: "Is it your first time?" };
    expect(validateReply({ text: "Yes, it's my first time.", noteIds: [] }, theirs).ok).toBe(false);
    expect(validateReply({ text: "Yes, it's my first time.", noteIds: [] }, { ...theirs, typed: "yes my first time" }).ok).toBe(true);
  });

  it("leaves everyday replies alone", () => {
    expect(bad("Not sure.")).toBe(true);
    expect(bad("One moment please.")).toBe(true);
    expect(bad("Yes, thanks.")).toBe(true);
  });
});

describe("digit durations and dates echoed from the partner (fix round 1)", () => {
  const ask = (partnerSaid: string, extra: Partial<ValidationSources> = {}) => sources({ partnerSaid, ownLines: "", history: partnerSaid, ...extra });
  const ok = (text: string, s: ValidationSources, noteIds: string[] = []) => validateReply({ text, noteIds }, s).ok;

  it("does not let the partner's digits become the person's history", () => {
    expect(ok("Yes, 2 weeks.", ask("Have you been on it for 2 weeks?"))).toBe(false);
    expect(ok("Yes, since 2019.", ask("Have you had it since 2019?"))).toBe(false);
    expect(ok("On March 3rd.", ask("Was it on March 3rd?"))).toBe(false);
    expect(ok("About 3 months.", ask("How long, about 3 months?"))).toBe(false);
  });

  it("accepts them from a cited note or the person's own lines", () => {
    const s = ask("Have you been on it for 2 weeks?");
    expect(ok("Yes, 2 weeks.", { ...s, notes: new Map([["n", "I started it 2 weeks ago."]]) }, ["n"])).toBe(true);
    expect(ok("Yes, 2 weeks.", { ...s, ownLines: "It has been 2 weeks." })).toBe(true);
    expect(ok("Yes, 2 weeks.", { ...s, typed: "2 weeks" })).toBe(true);
  });
});

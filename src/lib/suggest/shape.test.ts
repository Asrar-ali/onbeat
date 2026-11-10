import { describe, expect, it } from "vitest";
import type { Reply } from "@/lib/types";
import { HOLD_ON_REPLY } from "./guard";
import { shapeReplies } from "./shape";

const r = (text: string, source: Reply["source"] = "model"): Reply => ({ text, noteIds: [], source });
const texts = (replies: Reply[]) => replies.map((x) => x.text);

describe("shapeReplies", () => {
  it("puts Yes, then No, then a detail for a yes or no question", () => {
    expect(texts(shapeReplies([r("Soup is fine."), r("No, thanks."), r("Yes, please.")], "Do you want soup?"))).toEqual(["Yes, please.", "No, thanks.", "Soup is fine."]);
  });
  it("adds Yes and No and Not sure when the model gave only stall lines", () => {
    expect(texts(shapeReplies([r("One moment, please."), r("Please wait."), r("Just a second.")], "Do you want soup? Is this seat okay?"))).toEqual(["Yes.", "No.", "Not sure."]);
  });
  it("answers the last question when there are two", () => {
    expect(texts(shapeReplies([r("The window one.")], "What size? Is this seat okay?"))).toEqual(["Yes.", "No.", "The window one."]);
  });
  it("removes stall lines from other questions too", () => {
    expect(texts(shapeReplies([r("One moment, please."), r("Large, please."), r("Hold on a second.")], "What size would you like?"))).toEqual(["Large, please."]);
  });
  it("leaves choice questions alone", () => {
    expect(texts(shapeReplies([r("Tea, please."), r("Coffee, please.")], "Do you want tea or coffee?"))).toEqual(["Tea, please.", "Coffee, please."]);
  });
  it("keeps the person's own phrases, and never lets the hold line take a numbered slot", () => {
    expect(texts(shapeReplies([r(HOLD_ON_REPLY)], "Are you in pain?"))).toEqual(["Not sure.", "Let me type that."]);
    expect(texts(shapeReplies([r("Hold on, typing.", "phrase"), r("Large.")], "What size?"))).toEqual(["Hold on, typing.", "Large."]);
  });
  it("never adds Yes or No to a health question", () => {
    expect(texts(shapeReplies([r("Not sure.")], "Are you in pain?"))).toEqual(["Not sure.", "Let me type that."]);
  });
  it("never leaves a yes or no question with one reply, and puts the direct answers first", () => {
    expect(texts(shapeReplies([r("Maybe later."), r(HOLD_ON_REPLY)], "Do you want soup?"))).toEqual(["Yes.", "No.", "Maybe later."]);
    expect(texts(shapeReplies([r("Maybe, I will see."), r("No, thank you.")], "Are you in pain?"))).toEqual(["No, thank you.", "Maybe, I will see."]);
    expect(texts(shapeReplies([r(HOLD_ON_REPLY)], "Is your arm sore?"))).toEqual(["Not sure.", "Let me type that."]);
  });
  describe("medicine history the notes do not answer (Tom)", () => {
    const withNote = (text: string, note: string): Reply => ({ text, noteIds: ["n1"], noteTexts: { n1: note }, source: "model" });
    it.each(["Is this your first time on this one?", "Are you still taking baclofen?", "How long have you been on it?", "When did you last take it?"])("%s", (q) => {
      expect(texts(shapeReplies([r("Yes, I am."), r("No."), r("About a year."), r("Not sure.")], q, "", true))).toEqual(["Not sure.", "Let me type that."]);
    });
    it("a note that says it leads", () => {
      const answer = withNote("Yes, I still take it.", "I still take baclofen 10 mg every night.");
      expect(texts(shapeReplies([r("No."), answer], "Are you still taking baclofen?"))).toEqual(["Yes, I still take it.", "Not sure.", "Let me type that."]);
    });
    it("a note that only names the medicine does not answer how long", () => {
      expect(texts(shapeReplies([withNote("Yes, I am.", "I take baclofen 10 mg.")], "Are you still taking baclofen?"))).toEqual(["Not sure.", "Let me type that."]);
    });
    it("what the person typed backs their own answer", () => {
      expect(texts(shapeReplies([r("Yes, I am.")], "Are you still taking baclofen?", "yes"))).toEqual(["Yes, I am.", "Not sure.", "Let me type that."]);
    });
  });
});

describe("fix round 1: history and punctuation", () => {
  const note = (text: string, note: string): Reply => ({ text, noteIds: ["n1"], noteTexts: { n1: note }, source: "model" });
  it("a typed no does not let 'Yes, been on it for years.' stand", () => {
    expect(texts(shapeReplies([r("Yes, been on it for years.")], "Are you still taking baclofen?", "no"))).toEqual(["Not sure.", "Let me type that."]);
  });
  it("a typed yes backs yes but not a duration the person did not type", () => {
    expect(texts(shapeReplies([r("Yes, been on it for years."), r("Yes, I am.")], "Are you still taking baclofen?", "yes"))).toEqual(["Yes, I am.", "Not sure.", "Let me type that."]);
    expect(texts(shapeReplies([r("Yes, for years.")], "How long have you taken it?", "yes, years", true))).toEqual(["Yes, for years.", "Not sure.", "Let me type that."]);
  });
  it("a note must name the medicine, not merely contain a time word", () => {
    expect(texts(shapeReplies([note("Yes, I am.", "I walk every day for an hour.")], "Are you still taking baclofen?"))).toEqual(["Not sure.", "Let me type that."]);
    expect(texts(shapeReplies([note("Yes, I am.", "I still take baclofen every night.")], "Are you still taking baclofen?"))).toEqual(["Yes, I am.", "Not sure.", "Let me type that."]);
  });
  it("a health pack applies the history check to a line with no medicine word", () => {
    expect(texts(shapeReplies([r("Yes, first time."), r("No.")], "Is this your first time on this one?", "", true))).toEqual(["Not sure.", "Let me type that."]);
  });
  it("finds a question without its question mark (speech to text)", () => {
    expect(texts(shapeReplies([r("Large, please.")], "do you want soup"))).toEqual(["Yes.", "No.", "Large, please."]);
    expect(texts(shapeReplies([r("Yes, I am.")], "are you still taking baclofen", "", true))).toEqual(["Not sure.", "Let me type that."]);
  });
});

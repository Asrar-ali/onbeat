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
  it("keeps the hold line the health guard makes, and the person's own phrases", () => {
    expect(texts(shapeReplies([r(HOLD_ON_REPLY)], "Are you in pain?"))).toEqual([HOLD_ON_REPLY]);
    expect(texts(shapeReplies([r("Hold on, typing.", "phrase"), r("Large.")], "What size?"))).toEqual(["Hold on, typing.", "Large."]);
  });
  it("never adds Yes or No to a health question", () => {
    expect(texts(shapeReplies([r("Not sure.")], "Are you in pain?"))).toEqual(["Not sure."]);
  });
});

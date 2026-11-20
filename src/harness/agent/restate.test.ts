import { describe, expect, it } from "vitest";
import { withoutRestatement } from "./restate";

const lines = ["I use this device to talk.", "My right arm is weaker at night.", "Can you write that down for me?"];
const facts = [{ lines, title: "Physio visit" }];

describe("withoutRestatement", () => {
  it("drops a reply that only says it was saved and lists the lines", () => {
    const text = `Your script has been saved to your scripts. You can use these lines:\n1. ${lines[0]}\n2. ${lines[1]}\n3. ${lines[2]}\n`;
    expect(withoutRestatement(text, facts)).toBe("");
  });
  it("drops the lines on one line, with their numbers", () => {
    expect(withoutRestatement(`Saved! 1. ${lines[0]} 2. ${lines[1]} 3. ${lines[2]}`, facts)).toBe("");
  });
  it("keeps what is new", () => {
    const text = `Your script has been saved. You can use these lines:\n1. ${lines[0]}\nTo say them one by one, open Scripts and press Run.`;
    expect(withoutRestatement(text, facts)).toBe("To say them one by one, open Scripts and press Run.");
  });
  it("keeps an offer that follows", () => {
    expect(withoutRestatement("I've saved the script. Would you like me to add another?", facts)).toBe("Would you like me to add another?");
    expect(withoutRestatement("Done. Let me know if you need more.", facts)).toBe("Let me know if you need more.");
  });
  it("drops a bare done and a sentence that gives the title", () => {
    expect(withoutRestatement("Done.", facts)).toBe("");
    expect(withoutRestatement("Physio visit.", facts)).toBe("");
  });
  it("leaves text that repeats nothing unchanged", () => {
    const text = "Your arm is weaker at night. That is worth telling them.";
    expect(withoutRestatement(text, facts)).toBe(text);
  });
  it("leaves a line the person did not save", () => {
    expect(withoutRestatement("Saved. 1. I walk with a frame.", facts)).toBe("1. I walk with a frame.");
  });
  it("handles an empty reply", () => {
    expect(withoutRestatement("", facts)).toBe("");
  });
});

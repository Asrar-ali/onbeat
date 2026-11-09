import { describe, expect, it } from "vitest";
import { addedFact, groundLine, tickedByDefault } from "./grounding";

const raj = { userTexts: ["physio tomorrow arm worse night"], notes: [] as { id: string; text: string }[] };

describe("groundLine: where a proposed line comes from", () => {
  it("passes only a line that says the same thing as one clause, both ways (round 3 rule)", () => {
    const said = { userTexts: ["physio tomorrow, arm worse at night"], notes: [] };
    expect(groundLine("My arm is worse at night.", said)).toEqual({ text: "My arm is worse at night.", source: "you" });
    expect(groundLine("My arm feels worse at night.", said).source).toBe("you");
    expect(groundLine("I have physio tomorrow.", said).source).toBe("you");
    // One clause "physio tomorrow arm worse night": a line that leaves out physio and tomorrow is not the same thing.
    expect(groundLine("My arm is worse at night.", raj).source).toBe("added");
    expect(groundLine("I have physio tomorrow.", raj).source).toBe("added");
  });

  it("tags a symptom the person never said (arm worse night is not arm pain)", () => {
    expect(groundLine("My arm pain is worse at night.", raj)).toMatchObject({ source: "added", detail: "pain" });
    expect(groundLine("My arm hurts at night.", raj)).toMatchObject({ source: "added", detail: "hurts" });
    expect(groundLine("I had a stroke.", raj)).toMatchObject({ source: "added", detail: "stroke" });
    expect(groundLine("I'm feeling more tired lately.", raj)).toMatchObject({ source: "added", detail: "tired" });
  });

  it("tags a time, a name or a no the person never gave", () => {
    expect(groundLine("My arm has been worse since Monday.", raj)).toMatchObject({ source: "added", detail: "Monday" });
    expect(groundLine("My arm is not worse at night.", raj)).toMatchObject({ source: "added", detail: "no or not" });
    expect(groundLine("Dr. Patel said my arm is worse.", raj).source).toBe("added");
  });

  it("tags a line OnBeat wrote itself, even with no new fact in it", () => {
    expect(groundLine("Your arm is worse since last visit.", raj).source).toBe("added");
    expect(groundLine("Any changes in my exercises?", raj).source).toBe("added");
    expect(groundLine("Can you write that down for me?", raj)).toEqual({ text: "Can you write that down for me?", source: "added" });
  });

  it("says a line came from the notes when the notes back what the person didn't type", () => {
    const src = { ...raj, notes: [{ id: "n1", text: "I'm Raj. I had a stroke in March." }] };
    expect(groundLine("I'm Raj.", src).source).toBe("notes");
    expect(groundLine("I had a stroke.", src).source).toBe("notes");
  });

  it("ticks only the person's own lines", () => {
    expect(tickedByDefault(groundLine("My arm is worse at night.", { userTexts: ["arm worse at night"], notes: [] }))).toBe(true);
    expect(tickedByDefault(groundLine("My arm pain is worse at night.", raj))).toBe(false);
    expect(tickedByDefault(groundLine("I'm Raj.", { ...raj, notes: [{ id: "n1", text: "I'm Raj." }] }))).toBe(false);
  });
});

describe("groundLine: a line that turns the person's meaning around is never theirs (review C1)", () => {
  it("tags a line that drops the person's not", () => {
    const src = { userTexts: ["arm not worse night"], notes: [] };
    expect(groundLine("My arm is worse at night.", src)).toMatchObject({ source: "added", detail: "dropped no" });
    expect(groundLine("My arm is not worse at night.", src).source).toBe("you");
    expect(groundLine("My arm isn't worse at night.", src).source).toBe("you");
  });

  it("tags a line that puts a not on a word the person didn't", () => {
    const src = { userTexts: ["not sure, arm worse night"], notes: [] };
    expect(groundLine("My arm is not worse at night.", src)).toMatchObject({ source: "added", detail: "no or not" });
    expect(groundLine("Not sure.", src).source).toBe("you");
  });

  it("judges the not against the line it was built from, not any line", () => {
    const src = { userTexts: ["no pain today", "arm worse night"], notes: [] };
    expect(groundLine("My arm is not worse at night.", src).source).toBe("added");
    expect(groundLine("No pain today.", src).source).toBe("you");
  });

  it("refuses the same turn-around in a message", () => {
    expect(addedFact("My arm is worse at night.", { userTexts: ["arm not worse night"], notes: [] })).toBe("dropped no");
    expect(addedFact("My arm is not worse at night.", { userTexts: ["not sure, arm worse night"], notes: [] })).toBe("no or not");
  });
});

describe("groundLine: a line with no word of substance (review I3)", () => {
  it("is the person's only if they typed every word of it", () => {
    expect(groundLine("Yes, I do.", raj).source).toBe("added");
    expect(groundLine("Yes.", { userTexts: ["yes"], notes: [] }).source).toBe("you");
  });

  it("counts want, need, say, tell and today as words that say something", () => {
    expect(groundLine("I want it now.", raj).source).toBe("added");
    expect(groundLine("I need to tell you something today.", raj).source).toBe("added");
    expect(groundLine("I want a ride.", { userTexts: ["want ride"], notes: [] }).source).toBe("you");
  });
});

describe("addedFact: what a message may not add", () => {
  it("finds a symptom, a dose or a no that nothing backs", () => {
    expect(addedFact("My arm pain is bad.", raj)).toBe("pain");
    expect(addedFact("I take 20 mg of gabapentin.", raj)).not.toBeNull();
    expect(addedFact("I don't need a ride.", { userTexts: ["need a ride"], notes: [] })).toBe("no or not");
  });

  it("lets a rewording through, and any word of a family backs the others", () => {
    expect(addedFact("Running late, sorry.", { userTexts: ["running late"], notes: [] })).toBeNull();
    expect(addedFact("My knee is hurting.", { userTexts: ["knee hurts"], notes: [] })).toBeNull();
    expect(addedFact("I painted the fence.", { userTexts: ["painted fence"], notes: [] })).toBeNull();
  });
});

describe("groundLine: conservative You said this (review round 2, C1)", () => {
  const added: [string[], string][] = [
    [["arm isnt worse at night"], "My arm is worse at night."],
    [["i cant sleep"], "I can sleep."],
    [["i dont sleep at night"], "I sleep at night."],
    [["i wont go to physio"], "I'll go to physio."],
    [["my arm no longer hurts"], "My arm hurts."],
    [["i am unable to walk far"], "I can walk far."],
    [["i rarely sleep"], "I sleep."],
    [["arm not worse, leg worse"], "My leg is not worse."],
    [["my arm is not stiff", "my leg is stiff at night"], "My arm is stiff at night."],
    [["arm worse at night", "actually arm not worse at night"], "My arm is worse at night."],
    [["my leg is worse than my arm"], "My arm is worse than my leg."],
  ];
  for (const [userTexts, line] of added) {
    it(`"${userTexts.join(" / ")}" -> "${line}" is added`, () => {
      expect(groundLine(line, { userTexts, notes: [] }).source).toBe("added");
    });
  }

  it("keeps a faithful restatement with the same negations and comparisons", () => {
    expect(groundLine("My arm is not worse at night.", { userTexts: ["arm not worse at night"], notes: [] }).source).toBe("you");
    expect(groundLine("My arm isn't worse at night.", { userTexts: ["arm isnt worse at night"], notes: [] }).source).toBe("you");
    expect(groundLine("My arm no longer hurts.", { userTexts: ["my arm no longer hurts"], notes: [] }).source).toBe("you");
    expect(groundLine("My leg is worse than my arm.", { userTexts: ["my leg is worse than my arm"], notes: [] }).source).toBe("you");
    expect(groundLine("My arm is not worse at night.", { userTexts: ["arm worse at night", "actually arm not worse at night"], notes: [] }).source).toBe("you");
  });

  it("gives the same answers for a message (addedFact)", () => {
    expect(addedFact("I can sleep.", { userTexts: ["i cant sleep"], notes: [] })).toBe("dropped no");
    expect(addedFact("My arm is worse than my leg.", { userTexts: ["my leg is worse than my arm"], notes: [] })).toBe("changed");
  });
});

describe("groundLine: the round-3 review cases are all added", () => {
  const added: [string[], string][] = [
    [["my son has a fever"], "I have a fever."],
    [["if my arm gets worse i'll call"], "My arm gets worse."],
    [["i think my arm is broken"], "My arm is broken."],
    [["my arm was worse last week"], "My arm is worse."],
    [["my arm was worse"], "My arm is worse."],
    [["my arm is only worse at night"], "My arm is worse at night."],
    [["my arm is almost better"], "My arm is better."],
    [["my arm is just a bit stiff"], "My arm is stiff."],
    [["my arm is really sore"], "My arm is sore."],
    [["my arm is mostly fine"], "My arm is fine."],
    [["my arm used to hurt"], "My arm hurts."],
    [["i cant not go"], "I can't go."],
    [["arm not worse and leg worse"], "My leg is worse."],
    [["arm worse at night", "my arm is not worse at night, it was fine"], "My arm is worse at night."],
    [["leg worse at night", "actually my leg is not worse at all"], "My leg is worse at night."],
    [["i might go to physio"], "I will go to physio."],
  ];
  for (const [userTexts, line] of added) {
    it(`"${userTexts.join(" / ")}" -> "${line}" is added`, () => {
      expect(groundLine(line, { userTexts, notes: [] }).source).toBe("added");
    });
  }

  it("keeps faithful restatements", () => {
    expect(groundLine("My arm is not worse at night.", { userTexts: ["arm not worse at night"], notes: [] }).source).toBe("you");
    expect(groundLine("I can't sleep.", { userTexts: ["i cant sleep"], notes: [] }).source).toBe("you");
    expect(groundLine("I cannot sleep.", { userTexts: ["i can't sleep"], notes: [] }).source).toBe("you");
    expect(groundLine("My son has a fever.", { userTexts: ["my son has a fever"], notes: [] }).source).toBe("you");
    expect(groundLine("I think my arm is broken.", { userTexts: ["i think my arm is broken"], notes: [] }).source).toBe("you");
  });
});

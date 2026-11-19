import { describe, expect, it } from "vitest";
import { Speculation } from "./speculation";

describe("Speculation", () => {
  it("waits for 3 words before the first request", () => {
    const s = new Speculation();
    expect(s.shouldSend("What size", 10_000)).toBe(false);
    expect(s.shouldSend("What size would", 10_000)).toBe(true);
  });

  it("sends at most every 5 s and only after 3 new words", () => {
    const s = new Speculation();
    s.sent("What size would", 10_000);
    expect(s.shouldSend("What size would you like today", 12_500)).toBe(false);
    expect(s.shouldSend("What size would you", 16_000)).toBe(false);
    expect(s.shouldSend("What size would you like today", 15_000)).toBe(true);
  });

  it("counts words again on a new turn but keeps the spacing", () => {
    const s = new Speculation();
    s.sent("one two three four five six", 10_000);
    s.newTurn();
    expect(s.shouldSend("Hi there Maya", 12_500)).toBe(false);
    expect(s.shouldSend("Hi there Maya", 15_000)).toBe(true);
  });

  it("skips the final request when the same words are on their way or answered", () => {
    const s = new Speculation();
    s.sent("what size would you like", 10_000);
    expect(s.needsFinal("What size would you like?")).toBe(false);
    s.finished("what size would you like", true);
    expect(s.needsFinal("What size would you like?")).toBe(false);
    expect(s.needsFinal("What size would you like today?")).toBe(true);
  });

  it("keeps an in-flight speculative request that misses at most 3 trailing words", () => {
    const s = new Speculation();
    s.sent("What size would you", 10_000);
    expect(s.needsFinal("What size would you like today then?")).toBe(false);
    expect(s.needsFinal("what size would you")).toBe(false);
  });

  it("aborts it when it misses 4", () => {
    const s = new Speculation();
    s.sent("What size would you", 10_000);
    expect(s.needsFinal("What size would you like it today then?")).toBe(true);
    // Words heard differently in the end are not a prefix, however few are missing.
    expect(s.needsFinal("What sides would you like?")).toBe(true);
    // Once answered, only the same words count: those replies are already on screen.
    s.finished("What size would you", true);
    expect(s.needsFinal("What size would you like?")).toBe(true);
  });

  it("asks again when the speculative request failed or the turn is over", () => {
    const s = new Speculation();
    s.sent("what size would you like", 10_000);
    s.finished("what size would you like", false);
    expect(s.needsFinal("What size would you like?")).toBe(true);
    s.sent("what size would", 20_000);
    s.finished("what size would", true);
    s.turnDone();
    expect(s.needsFinal("what size would")).toBe(true);
  });

  it("at a pause asks at once, unless a request already covers the words or one was just made", () => {
    const s = new Speculation();
    expect(s.shouldSendOnPause("What size", 10_000)).toBe(true);
    expect(s.shouldSendOnPause("What", 10_000)).toBe(false);
    s.sent("What size would you like", 10_000);
    // Made less than 1.5 s ago, or covering these words (3 may be missing).
    expect(s.shouldSendOnPause("What size would you like today", 10_800)).toBe(false);
    expect(s.shouldSendOnPause("What size would you like today", 12_000)).toBe(false);
    expect(s.shouldSendOnPause("What size would you like today then please sir", 12_000)).toBe(true);
    s.finished("What size would you like", true);
    expect(s.shouldSendOnPause("What size would you like", 12_000)).toBe(false);
    // The request is then kept for the finished line, as for any speculative one.
    expect(s.needsFinal("What size would you like?")).toBe(false);
  });

  it("on a line carried on after a pause, counts only the new words", () => {
    const s = new Speculation();
    s.newTurn("So the physio");
    expect(s.shouldSend("So the physio moved", 10_000)).toBe(false);
    expect(s.shouldSend("So the physio moved to Thursdays", 10_000)).toBe(true);
  });
});

describe("Speculation load limit", () => {
  it("asks at most twice per turn while the partner is still talking, then waits for the pause or the end", () => {
    const s = new Speculation();
    s.newTurn();
    expect(s.shouldSend("one two three", 10_000)).toBe(true);
    s.sent("one two three", 10_000);
    expect(s.shouldSend("one two three four five six", 16_000)).toBe(true);
    s.sent("one two three four five six", 16_000);
    expect(s.shouldSend("one two three four five six seven eight nine", 30_000)).toBe(false);
    // The pause request is still allowed, and a new turn starts the count again.
    expect(s.shouldSendOnPause("one two three four five six seven eight nine ten", 30_000)).toBe(true);
    s.newTurn();
    expect(s.shouldSend("a b c", 40_000)).toBe(true);
  });
});

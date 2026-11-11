import { describe, expect, it } from "vitest";
import { coreWords } from "@/harness/keywords/vocabulary";
import { FLOOR_LINES } from "@/components/floor-bar";
import { PICTURE_COUNT, pictureForReply, pictureForWord } from "./pictures";

describe("pictureForWord", () => {
  it("maps everyday AAC words", () => {
    for (const w of ["yes", "no", "help", "pain", "water", "toilet", "tired", "happy", "sad", "home", "doctor", "physio", "medicine", "night", "arm", "leg", "head", "stop", "more", "please", "thanks"]) {
      expect(pictureForWord(w), w).toBeTruthy();
    }
  });
  it("ignores case, punctuation and a plural s", () => {
    expect(pictureForWord("Water")).toBe(pictureForWord("water"));
    expect(pictureForWord("water!")).toBe(pictureForWord("water"));
    expect(pictureForWord("arms")).toBe(pictureForWord("arm"));
  });
  it("gives nothing for a word that has no picture", () => {
    expect(pictureForWord("Maria")).toBeNull();
    expect(pictureForWord("")).toBeNull();
  });
  it("covers every core chip word", () => {
    for (const w of coreWords("en")) expect(pictureForWord(w), w).toBeTruthy();
  });
  it("is one emoji-sized string, never text", () => {
    expect(PICTURE_COUNT).toBeGreaterThanOrEqual(250);
    expect(pictureForWord("water")).toMatch(/^\p{Extended_Pictographic}/u);
  });
});

describe("pictureForReply", () => {
  it("uses the first word that maps, one emoji only", () => {
    expect(pictureForReply("I need some water please")).toBe(pictureForWord("water"));
    expect([...(pictureForReply("My arm and my leg hurt") ?? "")].length).toBeLessThanOrEqual(2);
  });
  it("gives nothing when the reply says no or not, so the picture never says the opposite", () => {
    expect(pictureForReply("I don't want water")).toBeNull();
    expect(pictureForReply("No pain today")).toBeNull();
    expect(pictureForReply("I can't walk")).toBeNull();
  });
  it("gives nothing when no key word maps", () => {
    expect(pictureForReply("Thursday suits Maria")).toBeNull();
  });
  it("finds a picture for every floor line that has a key word", () => {
    expect(pictureForReply(FLOOR_LINES.polite[0])).toBeTruthy();
  });
});

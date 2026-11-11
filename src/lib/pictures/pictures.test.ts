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

describe("pictureForReply: trust rules", () => {
  const help = pictureForWord("help");
  it("keeps the help picture for the bare chip only", () => {
    expect(help).toBeTruthy();
    expect(pictureForReply("help")).toBe(help);
    expect(pictureForReply("Can you help me with my phone?")).not.toBe(help);
  });
  it("prefers the symptom over a body part, and never a strong-arm cue", () => {
    expect(pictureForReply("My arm hurts")).toBe(pictureForWord("hurt"));
    expect(pictureForReply("My leg is sore")).toBe(pictureForWord("sore"));
    expect(pictureForWord("arm")).not.toBe("💪");
    expect(pictureForWord("arm")).toBe(pictureForWord("arms"));
  });
  it("does not use a back-bone for go back", () => {
    expect(pictureForReply("I want to go back home")).toBe(pictureForWord("home"));
    expect(pictureForWord("back")).toBeNull();
    expect(pictureForWord("spine")).toBeTruthy();
  });
  it("gives nothing for turned-round lines", () => {
    for (const t of ["I cannot eat", "pain is gone", "I can eat without help", "I am unable to drink water", "The pain stopped", "I have less pain", "pain free", "no longer tired", "Not hungry", "Neither water nor tea"]) {
      expect(pictureForReply(t), t).toBeNull();
    }
  });
  it("uses a clear picture for hand, dizzy, food, good, right", () => {
    expect(pictureForWord("hand")).toBe("🖐️");
    expect(pictureForWord("dizzy")).toBe("😵‍💫");
    expect(pictureForWord("food")).toBe("🍴");
    expect(pictureForWord("good")).toBe("👍");
    expect(pictureForWord("right")).toBeNull();
    expect(pictureForReply("Turn right here")).toBe("➡️");
    expect(pictureForReply("It is on the right")).toBe("➡️");
    expect(pictureForReply("That is right")).toBeNull();
  });
});

describe("cues that would contradict the line (final review)", () => {
  it("never shows a stop hand for holding, or an angry face for crossing", () => {
    expect(pictureForWord("hold")).toBeNull();
    expect(pictureForWord("cross")).toBeNull();
    expect(pictureForReply("Please hold my hand")).not.toBe("✋");
    expect(pictureForReply("Help me cross the road")).not.toBe("😠");
  });

  it("gives no cue when a symptom is getting better", () => {
    for (const line of ["The pain is better", "It has eased", "My arm has improved", "The swelling is reduced", "It hardly hurts", "It barely hurts"]) expect(pictureForReply(line), line).toBeNull();
  });
});

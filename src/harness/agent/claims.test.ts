import { describe, expect, it } from "vitest";
import { NOTHING_SAVED, NOTHING_SENT, scrubClaims } from "./claims";

const none = { share: false, save: false };

describe("scrubClaims", () => {
  it("replaces a claim to share or send that nothing backs (R01: 'Will share your notes')", () => {
    expect(scrubClaims("Will share your notes for the physio session.", none)).toBe(NOTHING_SENT);
    expect(scrubClaims("Here's what we put together. Let's hand this over to your calendar for tomorrow.", none)).toBe(`Here's what we put together.\n\n${NOTHING_SENT}`);
  });

  it("replaces a claim to save that nothing backs", () => {
    expect(scrubClaims("I saved it to your notes.", none)).toBe(NOTHING_SAVED);
  });

  it("keeps a question, which is an offer, and text that claims nothing", () => {
    expect(scrubClaims("Do you want to share it with Maria?", none)).toBe("Do you want to share it with Maria?");
    expect(scrubClaims("Is your arm better or worse?", none)).toBe("Is your arm better or worse?");
  });

  it("keeps the claim when a card or receipt backs it", () => {
    expect(scrubClaims("Your app opens to share it.", { share: true, save: false })).toBe("Your app opens to share it.");
    expect(scrubClaims("Tick the lines to save.", { share: false, save: true })).toBe("Tick the lines to save.");
  });
});

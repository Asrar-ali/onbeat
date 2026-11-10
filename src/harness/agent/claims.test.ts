import { describe, expect, it } from "vitest";
import { NOTHING_SAVED, NOTHING_SENT, scrubClaims } from "./claims";

const none = { share: "no", save: "no" } as const;

describe("scrubClaims", () => {
  it("replaces a claim to share or send that nothing backs (R01: 'Will share your notes')", () => {
    expect(scrubClaims("Will share your notes for the physio session.", none)).toBe(NOTHING_SENT);
    expect(scrubClaims("Here's what we put together. Let's hand this over to your calendar for tomorrow.", none)).toBe(`Here's what we put together.

${NOTHING_SENT}`);
  });

  it("catches told, let them know, and will see it", () => {
    expect(scrubClaims("I told Maria.", none)).toBe(NOTHING_SENT);
    expect(scrubClaims("I'll let Maria know.", none)).toBe(NOTHING_SENT);
    expect(scrubClaims("Your physio will see it before the visit.", none)).toBe(NOTHING_SENT);
    expect(scrubClaims("I've written it down for your physio.", none)).toBe(NOTHING_SENT);
    expect(scrubClaims("I wrote it down for you.", none)).toBe(NOTHING_SENT);
  });

  it("replaces a claim to save that nothing backs", () => {
    expect(scrubClaims("I saved it to your notes.", none)).toBe(NOTHING_SAVED);
  });

  it("keeps an offer, and a question that claims nothing, but not a claim dressed as a question", () => {
    expect(scrubClaims("Do you want to share it with Maria?", none)).toBe("Do you want to share it with Maria?");
    expect(scrubClaims("Is your arm better or worse?", none)).toBe("Is your arm better or worse?");
    expect(scrubClaims("I sent it to Maria, okay?", none)).toBe(NOTHING_SENT);
  });

  it("a card backs what will happen; only a receipt backs what did", () => {
    expect(scrubClaims("Your app opens to share it.", { share: "asked", save: "no" })).toBe("Your app opens to share it.");
    expect(scrubClaims("Tick the lines to save.", { share: "no", save: "asked" })).toBe("Tick the lines to save.");
    expect(scrubClaims("I saved it to your scripts.", { share: "no", save: "asked" })).toBe(NOTHING_SAVED);
    expect(scrubClaims("I saved it to your scripts.", { share: "no", save: "done" })).toBe("I saved it to your scripts.");
  });
});

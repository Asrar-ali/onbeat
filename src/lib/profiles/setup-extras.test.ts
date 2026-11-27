import { describe, expect, it } from "vitest";
import { chosenPhrases, DEFAULT_PACK_IDS, phraseRecords, STARTER_PACKS } from "@/data/starter-phrases";
import { healthDrafts, HEALTH_MAX, NOTE_MAX, setupNotes, toneDrafts, TONES } from "./notes";

const notesFor = (drafts: ReturnType<typeof healthDrafts>) => setupNotes({ name: "Tom", about: "", drafts }, 1);

describe("healthDrafts", () => {
  it("makes a pinned about-me note for an allergy", () => {
    const [, n] = notesFor(healthDrafts({ allergy: "some", allergyText: " penicillin. " }));
    expect(n).toMatchObject({ kind: "about-me", text: "I'm allergic to penicillin.", pinned: true });
  });
  it("makes a pinned note for no allergies, and none for not sure", () => {
    const [, n] = notesFor(healthDrafts({ allergy: "none", allergyText: "ignored" }));
    expect(n).toMatchObject({ kind: "about-me", text: "I have no known allergies.", pinned: true });
    expect(healthDrafts({ allergy: "unsure" })).toEqual([]);
  });
  it("makes no allergy note for an empty field", () => {
    expect(healthDrafts({ allergy: "some", allergyText: "  " })).toEqual([]);
  });
  it("makes a pinned routine note for medicines", () => {
    const [, n] = notesFor(healthDrafts({ medicines: "Baclofen at night." }));
    expect(n).toMatchObject({ kind: "routine", text: "I take Baclofen at night.", pinned: true });
    expect(n.entities).toContain("Baclofen");
  });
  it("keeps every note within NOTE_MAX", () => {
    const long = "x".repeat(500);
    for (const n of notesFor(healthDrafts({ allergy: "some", allergyText: long, medicines: long }))) expect(n.text.length).toBeLessThanOrEqual(NOTE_MAX);
    expect(healthDrafts({ medicines: long })[0].text.length).toBeLessThanOrEqual(HEALTH_MAX + 10);
  });
});

describe("toneDrafts", () => {
  it("makes one pinned preference note per tone", () => {
    for (const t of TONES) {
      const [, n] = notesFor(toneDrafts(t.id));
      expect(n).toMatchObject({ kind: "preference", text: t.text, pinned: true });
    }
    expect(toneDrafts("simple")[0].text).toBe("I like my replies short and simple.");
    expect(toneDrafts(undefined)).toEqual([]);
  });
});

describe("starter phrases", () => {
  it("has the six packs, with Everyday, Doctor and Pharmacy on", () => {
    expect(STARTER_PACKS.map((p) => p.label)).toEqual(["Everyday", "Doctor", "Pharmacy", "Physio", "Shop or café", "Family and friends"]);
    expect(DEFAULT_PACK_IDS).toEqual(["everyday", "doctor", "pharmacy"]);
    expect(chosenPhrases(DEFAULT_PACK_IDS)).toHaveLength(14);
  });
  it("keeps every phrase short and without exclamation marks", () => {
    for (const p of STARTER_PACKS.flatMap((x) => x.phrases)) {
      expect(p.length).toBeLessThanOrEqual(60);
      expect(p).not.toContain("!");
    }
  });
  it("drops repeats across packs and custom phrases, ignoring case and punctuation", () => {
    expect(chosenPhrases(["everyday"], ["thank you", "  Yes,   please ", "Hello there"])).toEqual([
      "thank you",
      "Yes, please",
      "Hello there",
      "No, thank you.",
      "Give me a moment, I'm typing.",
      "Can you say that again, slowly?",
      "I understand.",
    ]);
    expect(chosenPhrases([], ["a", "A.", ""])).toEqual(["a"]);
  });
  it("stores them as quick phrases for anyone", () => {
    const [p] = phraseRecords(["Thank you."], 1_700_000_000_000);
    expect(p).toMatchObject({ text: "Thank you.", quick: true, timesUsed: 0 });
    expect(p.context.partnerId).toBeUndefined();
    expect(p.id).toMatch(/^p_/);
  });
});

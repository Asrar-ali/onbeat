import { describe, expect, it } from "vitest";
import type { Note } from "@/lib/types";
import { chipWords, coreGroups, coreWords, wordsFromNotes } from "./vocabulary";

const note = (id: string, text: string, entities: string[], updatedAt = 1): Note => ({ id, text, entities, kind: "person", pinned: false, createdAt: 1, updatedAt }) as Note;

describe("chip words", () => {
  it("offers a name, not the note's own text", () => {
    expect(wordsFromNotes([note("a", "Maria: my physio", ["Maria"])])).toEqual(["Maria"]);
  });

  it("offers a name once, whatever its case, even when two notes carry it", () => {
    const notes = [note("a", "My physio", ["Maria"], 2), note("b", "Lives near me", ["maria"], 1)];
    expect(wordsFromNotes(notes)).toEqual(["Maria"]);
    expect(chipWords({ notes }).filter((w) => w.toLowerCase() === "maria")).toHaveLength(1);
  });

  it("never offers the picker's own name as a word", () => {
    const words = chipWords({ notes: [note("a", "Words", ["Words"])], lastPartnerLine: "Any words today?" });
    expect(words.map((w) => w.toLowerCase())).not.toContain("words");
  });

  it("still starts with words from what was just said, then names, then everyday words", () => {
    const words = chipWords({ notes: [note("a", "x", ["Maria"])], lastPartnerLine: "Does it hurt at night?" });
    expect(words.slice(0, 4)).toEqual(["hurt", "night", "Maria", "yes"]);
  });

  it("groups every everyday word exactly once, in a fixed order", () => {
    const groups = coreGroups("en");
    expect(groups.map((g) => g.label)).toEqual(["Answer", "Need", "Feel", "Places"]);
    const all = groups.flatMap((g) => g.words);
    expect([...all].sort()).toEqual([...coreWords("en")].sort());
    expect(new Set(all).size).toBe(all.length);
    expect(coreGroups("en")).toEqual(groups);
  });
});

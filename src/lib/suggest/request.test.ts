import { describe, expect, it } from "vitest";
import { en } from "@/lib/language-packs/en";
import { historyBefore } from "@/lib/conversation/reducer";
import { MemoryStore } from "@/lib/memory/store";
import type { Note, Turn } from "@/lib/types";
import { SuggestRequestSchema } from "./protocol";
import { buildSuggestRequest, clampInput } from "./request";

const NOTES: Note[] = [
  { id: "cafe", kind: "place", text: "Blue Door Café is my local coffee shop.", entities: ["Blue Door Café"], updatedAt: 0 },
  { id: "sam", kind: "person", text: "Sam is the barista at Blue Door Café.", entities: ["Sam", "Blue Door Café"], updatedAt: 0 },
];

describe("clampInput", () => {
  it("keeps the start of the typed text and the end of what the partner said", () => {
    const out = clampInput({ typed: "a".repeat(600), partnerSaid: `${"x".repeat(1000)}END` });
    expect(out.typed).toHaveLength(500);
    expect(out.partnerSaid).toHaveLength(1000);
    expect(out.partnerSaid.endsWith("END")).toBe(true);
  });
});

describe("buildSuggestRequest", () => {
  it("builds the body and the validation sources from memory", async () => {
    const memory = await MemoryStore.create();
    await memory.replaceAll(NOTES, []);
    const { body, sources } = await buildSuggestRequest({
      memory,
      pack: en,
      input: { mode: "replies", typed: "my usual", partnerSaid: "Hi", context: { now: new Date(2026, 8, 29, 8), partnerId: "sam" } },
      simple: true,
    });
    expect(body.maxWords).toBe(en.simpleMaxWords);
    expect(body.contextLine).toContain("Talking with: Sam.");
    expect(body.notes.length).toBeLessThanOrEqual(8);
    expect(sources.context).toBe(body.contextLine);
    expect(sources.typed).toBe("my usual");
    expect([...sources.notes.keys()]).toEqual(body.notes.map((n) => n.id));
  });

  it("sends the last 4 turns oldest first, truncated to 300 chars, without the current partner line", async () => {
    const memory = await MemoryStore.create();
    const turn = (id: string, speaker: Turn["speaker"], text: string): Turn => ({ id, speaker, text, at: Number(id) });
    const turns = [
      turn("1", "partner", "Morning."),
      turn("2", "user", "Morning, Sam."),
      turn("3", "partner", `${"x".repeat(400)} How was the weekend?`),
      turn("4", "user", `It was quiet. ${"y".repeat(400)}`),
      turn("5", "partner", "Glad to hear it."),
      turn("6", "user", "Thanks."),
      turn("7", "partner", "What can I get you?"),
    ];
    const { body } = await buildSuggestRequest({
      memory,
      pack: en,
      input: { mode: "replies", typed: "", partnerSaid: "What can I get you?", context: { now: new Date(2026, 8, 29, 8) }, history: historyBefore(turns, "7") },
      simple: false,
    });
    expect(body.history?.map((t) => t.speaker)).toEqual(["partner", "user", "partner", "user"]);
    expect(body.history?.map((t) => t.text.length)).toEqual([300, 300, 16, 7]);
    // A long line of theirs keeps its end, where the question is; one of yours keeps its start.
    expect(body.history?.[0].text.endsWith("How was the weekend?")).toBe(true);
    expect(body.history?.[1].text.startsWith("It was quiet.")).toBe(true);
    expect(body.history?.map((t) => t.text)).not.toContain("What can I get you?");
    expect(SuggestRequestSchema.safeParse(body).success).toBe(true);
  });

  it("sends no history when there is none", async () => {
    const memory = await MemoryStore.create();
    const { body } = await buildSuggestRequest({
      memory,
      pack: en,
      input: { mode: "replies", typed: "", partnerSaid: "Hi", context: { now: new Date(2026, 8, 29, 8) } },
      simple: false,
    });
    expect(body.history).toEqual([]);
  });
});

describe("historyBefore", () => {
  const turns: Turn[] = [
    { id: "a", speaker: "partner", text: "What size?", at: 1 },
    { id: "b", speaker: "user", text: "Large.", at: 2 },
  ];
  it("stops before the line being answered, and keeps everything for a line still being spoken", () => {
    expect(historyBefore(turns, "b").map((t) => t.id)).toEqual(["a"]);
    expect(historyBefore(turns, "a")).toEqual([]);
    expect(historyBefore(turns, undefined).map((t) => t.id)).toEqual(["a", "b"]);
  });
});

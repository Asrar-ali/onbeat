import { describe, expect, it } from "vitest";
import { buildEpisode } from "@/harness/memory/episodes";
import { MemoryStore } from "@/lib/memory/store";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { buildNote } from "@/lib/profiles/notes";
import type { Note } from "@/lib/types";
import { runClientTool } from "./client-tools";

const DAY = 86_400_000;
const env = () => ({ profileId: "p1", kv: memoryKeyValue() });
const user = (text: string) => ({ speaker: "user" as const, text });

async function withEpisodes() {
  const memory = await MemoryStore.create();
  const patel = buildEpisode({
    lines: [user("Swallowing is harder at dinner now."), user("It started about two weeks ago.")],
    partnerName: "Dr. Patel",
    at: Date.now() - 400 * DAY,
  })!;
  const other = buildEpisode({ lines: [user("The bus was late again today."), user("I waited forty minutes outside.")], partnerName: "Sam", at: Date.now() - 2 * DAY })!;
  const gp: Note = { id: "gp", kind: "person", text: "Dr. Patel is my family doctor.", entities: ["Dr. Patel"], updatedAt: 1 };
  await memory.replaceAll([gp, buildNote(patel, { id: "e1", now: Date.now() }), buildNote(other, { id: "e2", now: Date.now() })], []);
  return memory;
}

describe("notes.search and episodes", () => {
  it("finds a kept episode for 'what did I tell Dr. Patel'", async () => {
    const memory = await withEpisodes();
    const r = await runClientTool("c1", "notes.search", { query: "what did I tell Dr. Patel" }, memory, env());
    expect(r.ok).toBe(true);
    const found = r.result as { id: string; kind: string; text: string }[];
    expect(found.map((n) => n.id)).toContain("e1");
    expect(found.find((n) => n.id === "e1")?.kind).toBe("episode");
    expect(found.find((n) => n.id === "e1")?.text).toContain("Swallowing is harder at dinner");
  });

  it("finds an episode by what was said, even a year later", async () => {
    const memory = await withEpisodes();
    const r = await runClientTool("c2", "notes.search", { query: "swallowing at dinner" }, memory, env());
    expect((r.result as { id: string }[]).map((n) => n.id)).toContain("e1");
  });
});

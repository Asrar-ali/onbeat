import { describe, expect, it } from "vitest";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { ProfileRegistry } from "@/lib/profiles/registry";
import { closeProfileMemory, openProfileMemory } from "./browser";

const note = (id: string, text: string) => ({ id, kind: "about-me" as const, text, entities: [], updatedAt: 1 });

describe("openProfileMemory", () => {
  it("gives every caller the same store for a profile, so a save from one is seen by the other", async () => {
    const reg = await ProfileRegistry.open(memoryKeyValue(), { durable: false });
    const [a, b] = await Promise.all([openProfileMemory(reg, "p1"), openProfileMemory(reg, "p1")]);
    expect(b).toBe(a);
    await a.upsertNote(note("n1", "I use a cane."));
    expect((await openProfileMemory(reg, "p1")).getNote("n1")?.text).toBe("I use a cane.");
  });

  it("keeps profiles and registries apart", async () => {
    const reg = await ProfileRegistry.open(memoryKeyValue(), { durable: false });
    const other = await ProfileRegistry.open(memoryKeyValue(), { durable: false });
    const p1 = await openProfileMemory(reg, "p1");
    expect(await openProfileMemory(reg, "p2")).not.toBe(p1);
    expect(await openProfileMemory(other, "p1")).not.toBe(p1);
  });

  it("opens a fresh store after it is closed", async () => {
    const reg = await ProfileRegistry.open(memoryKeyValue(), { durable: false });
    const first = await openProfileMemory(reg, "p1");
    await first.upsertNote(note("n1", "Saved before closing."));
    closeProfileMemory(reg, "p1");
    const again = await openProfileMemory(reg, "p1");
    expect(again).not.toBe(first);
    expect(again.getNote("n1")?.text).toBe("Saved before closing.");
  });
});

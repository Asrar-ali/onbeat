import { describe, expect, it } from "vitest";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { appendLedger, exportLedger, hashText, keepMyWords, readLedger, setKeepMyWords, type LedgerEntry } from "./ledger";

const entry = async (text: string, over: Partial<LedgerEntry> = {}): Promise<LedgerEntry> => ({
  at: 1_800_000_000_000,
  kind: "spoken",
  how: "typed",
  aiDrafted: false,
  textHash: await hashText(text),
  text,
  ...over,
});

describe("authorship ledger", () => {
  it("hashes text with SHA-256", async () => {
    expect(await hashText("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("appends, reads back in order and exports as JSON", async () => {
    const kv = memoryKeyValue();
    const a = await entry("Hello.");
    const b = await entry("Share my questions", { kind: "action", how: "agent-approved", aiDrafted: true, tool: "handoff.share" });
    await appendLedger("p1", a, kv);
    await appendLedger("p1", b, kv);
    const strip = (e: LedgerEntry) => ({ ...e, text: undefined });
    // toEqual treats a missing key and an undefined one alike; the words are not stored either way.
    expect(await readLedger("p1", kv)).toEqual([strip(a), strip(b)]);
    expect((await readLedger("p1", kv)).every((e) => !("text" in e))).toBe(true);
    const exported = JSON.parse(await exportLedger("p1", kv));
    expect(exported).toEqual({ v: 1, profileId: "p1", exportedAt: expect.any(Number), entries: [strip(a), strip(b)] });
    expect(await readLedger("p2", kv)).toEqual([]);
  });

  it("leaves the words out unless the person turned on keep my words", async () => {
    const kv = memoryKeyValue();
    expect(await keepMyWords("p1", kv)).toBe(false);
    await appendLedger("p1", await entry("Not kept."), kv);
    await setKeepMyWords("p1", true, kv);
    await appendLedger("p1", await entry("Kept."), kv);
    const [first, second] = await readLedger("p1", kv);
    expect(first.text).toBeUndefined();
    expect(first.textHash).toBe(await hashText("Not kept."));
    expect(second.text).toBe("Kept.");
  });

  it("keeps every entry when many arrive at once", async () => {
    const kv = memoryKeyValue();
    await Promise.all(Array.from({ length: 20 }, async (_, i) => appendLedger("p1", await entry(`line ${i}`), kv)));
    expect(await readLedger("p1", kv)).toHaveLength(20);
  });

  it("refuses an entry that isn't one", async () => {
    const kv = memoryKeyValue();
    await expect(appendLedger("p1", { ...(await entry("x")), how: "magic" } as unknown as LedgerEntry, kv)).rejects.toThrow();
    expect(await readLedger("p1", kv)).toEqual([]);
  });
});

import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { readLedger, setKeepMyWords } from "@/harness/ledger/ledger";
import { memoryKeyValue } from "@/lib/profiles/kv";
import type { Reply } from "@/lib/types";
import { ledgerHow, useSpokenLedger } from "./use-ledger";

const replies: Reply[] = [
  { text: "Large, please.", noteIds: [], source: "model" },
  { text: "My usual, please.", noteIds: [], source: "phrase" },
  { text: "I'm allergic to penicillin.", noteIds: ["n"], source: "notes" },
];
const settle = () => new Promise((r) => setTimeout(r, 30));

describe("ledgerHow", () => {
  it("tells picked, typed and quick lines apart", () => {
    expect(ledgerHow({}, "Large, please.", replies)).toEqual({ how: "picked", aiDrafted: true });
    expect(ledgerHow({}, "My usual, please.", replies)).toEqual({ how: "picked", aiDrafted: false });
    // Worded from the person's own notes: not drafted by the AI.
    expect(ledgerHow({}, "I'm allergic to penicillin.", replies)).toEqual({ how: "picked", aiDrafted: false });
    expect(ledgerHow({}, "Something else", replies)).toEqual({ how: "typed", aiDrafted: false });
    expect(ledgerHow({ isReaction: true }, "Ha!", replies)).toEqual({ how: "quick", aiDrafted: false });
    expect(ledgerHow({ quick: true }, "Large, please.", replies)).toEqual({ how: "quick", aiDrafted: false });
  });
});

describe("useSpokenLedger (UX-16)", () => {
  it("after 2 picked and 2 typed lines the ledger has 4 entries and no words", async () => {
    const kv = memoryKeyValue();
    const { result } = renderHook(() => useSpokenLedger({ profileId: "p1", offTheRecord: false, kv }));
    for (const [text, how] of [["Large, please.", "picked"], ["Medium, please.", "picked"], ["Hello there", "typed"], ["Thanks a lot", "typed"]] as const) {
      result.current(text, { how, aiDrafted: false });
    }
    await settle();
    const entries = await readLedger("p1", kv);
    expect(entries).toHaveLength(4);
    expect(entries.map((e) => e.how)).toEqual(["picked", "picked", "typed", "typed"]);
    expect(entries.every((e) => e.kind === "spoken" && e.text === undefined && /^[0-9a-f]{64}$/.test(e.textHash))).toBe(true);
    expect(JSON.stringify(entries)).not.toContain("Hello there");
  });

  it("keeps the words only when the person turned on keep my words", async () => {
    const kv = memoryKeyValue();
    await setKeepMyWords("p1", true, kv);
    const { result } = renderHook(() => useSpokenLedger({ profileId: "p1", offTheRecord: false, kv }));
    result.current("Hello there", { how: "typed", aiDrafted: false });
    await settle();
    expect((await readLedger("p1", kv))[0].text).toBe("Hello there");
  });

  it("records nothing off the record or without a saved profile", async () => {
    const kv = memoryKeyValue();
    const off = renderHook(() => useSpokenLedger({ profileId: "p1", offTheRecord: true, kv }));
    off.result.current("Hello", { how: "typed", aiDrafted: false });
    const none = renderHook(() => useSpokenLedger({ profileId: null, offTheRecord: false, kv }));
    none.result.current("Hello", { how: "typed", aiDrafted: false });
    await settle();
    expect(await readLedger("p1", kv)).toEqual([]);
  });
});

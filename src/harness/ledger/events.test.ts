import { describe, expect, it } from "vitest";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { appendLedgerEvent, ledgerEventsKey, readLedgerEvents } from "./events";

describe("ledger events", () => {
  it("keeps stops and declined asks in order, and nothing else", async () => {
    const kv = memoryKeyValue();
    await appendLedgerEvent("p1", { at: 5, event: "stopped" }, kv);
    await appendLedgerEvent("p1", { at: 9, event: "declined" }, kv);
    expect(await readLedgerEvents("p1", kv)).toEqual([
      { at: 5, event: "stopped" },
      { at: 9, event: "declined" },
    ]);
    expect(await readLedgerEvents("p2", kv)).toEqual([]);
  });

  it("skips anything stored that is not an event, and refuses to write one", async () => {
    const kv = memoryKeyValue();
    await kv.set(ledgerEventsKey("p1"), [{ at: 1, event: "stopped" }, { at: "x", event: "stopped" }, { at: 2, event: "words", text: "no" }, 7]);
    expect(await readLedgerEvents("p1", kv)).toEqual([{ at: 1, event: "stopped" }]);
    await expect(appendLedgerEvent("p1", { at: -1, event: "stopped" }, kv)).rejects.toThrow();
  });

  it("loses none when appends race", async () => {
    const kv = memoryKeyValue();
    await Promise.all(Array.from({ length: 10 }, (_, i) => appendLedgerEvent("p1", { at: i, event: "stopped" }, kv)));
    expect(await readLedgerEvents("p1", kv)).toHaveLength(10);
  });
});

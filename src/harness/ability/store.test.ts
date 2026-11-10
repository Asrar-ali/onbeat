import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { idbKeyValue, memoryKeyValue } from "@/lib/profiles/kv";
import { forgetSettings } from "@/lib/settings";
import { DEFAULT_ABILITY } from "./profile";
import { abilityKey, dayKey, energyKey, loadAbility, loadEnergy, saveAbility, saveEnergy } from "./store";

beforeEach(() => {
  localStorage.clear();
  forgetSettings();
});

describe("ability store", () => {
  it("gives the defaults to a profile that has saved nothing", async () => {
    expect(await loadAbility("p1", memoryKeyValue())).toEqual(DEFAULT_ABILITY);
  });

  it("saves and loads abilities for each profile apart", async () => {
    const kv = memoryKeyValue();
    await saveAbility("a", { ...DEFAULT_ABILITY, hands: "left", input: "switch" }, kv);
    expect(await loadAbility("a", kv)).toMatchObject({ hands: "left", input: "switch" });
    expect(await loadAbility("b", kv)).toEqual(DEFAULT_ABILITY);
  });

  it("round-trips through IndexedDB under ability:<profileId>", async () => {
    await saveAbility("idb-1", { ...DEFAULT_ABILITY, typing: "slow" });
    expect(await loadAbility("idb-1")).toMatchObject({ typing: "slow" });
    expect(await idbKeyValue().get(abilityKey("idb-1"))).toMatchObject({ v: 1, typing: "slow" });
    expect(abilityKey("idb-1")).toBe("ability:idb-1");
  });

  it("repairs a damaged record instead of failing", async () => {
    const kv = memoryKeyValue();
    await kv.set(abilityKey("p"), { v: 1, typing: "slow", hands: 7 });
    expect(await loadAbility("p", kv)).toEqual({ ...DEFAULT_ABILITY, typing: "slow" });
  });

  it("an old profile with Fewer, simpler replies on loads reading short", async () => {
    localStorage.setItem("onbeat:simple-language", "on");
    forgetSettings();
    expect(await loadAbility("old", memoryKeyValue())).toEqual({ ...DEFAULT_ABILITY, reading: "short" });
  });

  it("what the person saved wins over the old setting", async () => {
    localStorage.setItem("onbeat:simple-language", "on");
    forgetSettings();
    const kv = memoryKeyValue();
    await saveAbility("p", DEFAULT_ABILITY, kv);
    expect((await loadAbility("p", kv)).reading).toBe("full");
  });
});

describe("energy store", () => {
  it("is empty until an answer is saved, and keeps one answer for each day", async () => {
    const kv = memoryKeyValue();
    expect(await loadEnergy("p", "2026-10-29", kv)).toBeUndefined();
    await saveEnergy("p", "2026-10-29", "low", kv);
    expect(await loadEnergy("p", "2026-10-29", kv)).toBe("low");
    expect(await loadEnergy("p", "2026-10-30", kv)).toBeUndefined();
    expect(await loadEnergy("q", "2026-10-29", kv)).toBeUndefined();
    expect(await kv.get(energyKey("p", "2026-10-29"))).toBe("low");
    expect(energyKey("p", "2026-10-29")).toBe("energy:p:2026-10-29");
  });

  it("round-trips through IndexedDB", async () => {
    await saveEnergy("idb-2", "2026-01-02", "okay");
    expect(await loadEnergy("idb-2", "2026-01-02")).toBe("okay");
  });

  it("ignores a value that is not an energy", async () => {
    const kv = memoryKeyValue();
    await kv.set(energyKey("p", "d"), "tired");
    expect(await loadEnergy("p", "d", kv)).toBeUndefined();
  });
});

describe("dayKey", () => {
  it("is the local date as yyyy-mm-dd", () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(dayKey(new Date(2026, 9, 29, 0, 1))).toBe("2026-10-29");
  });
});

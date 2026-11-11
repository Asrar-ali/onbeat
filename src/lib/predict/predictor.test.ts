import { describe, expect, it } from "vitest";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { ProfileRegistry } from "@/lib/profiles/registry";
import { predictKey } from "./keys";
import { predict } from "./model";
import { Predictor } from "./predictor";

const words = (p: Predictor, text: string) => predict(p.model, [], {}, text).map((x) => x.word);

describe("Predictor", () => {
  it("learns spoken lines and keeps them for next time", async () => {
    const kv = memoryKeyValue();
    const p = await Predictor.open(kv, "a", () => true);
    await p.learn("I want water");
    expect(words(p, "I want ")).toEqual(["water"]);
    const again = await Predictor.open(kv, "a", () => true);
    expect(words(again, "I want ")).toEqual(["water"]);
  });
  it("learns nothing off the record, even if it was switched on after opening", async () => {
    const kv = memoryKeyValue();
    let record = true;
    const p = await Predictor.open(kv, "a", () => record);
    record = false;
    expect(await p.learn("secret thing")).toBe(false);
    expect(words(p, "secret ")).toEqual([]);
    expect(await kv.get(predictKey("a"))).toBeUndefined();
  });
  it("starts from the phrases already saved, but not off the record", async () => {
    const on = await Predictor.open(memoryKeyValue(), "a", () => true, ["good morning"]);
    expect(words(on, "good ")).toEqual(["morning"]);
    const off = await Predictor.open(memoryKeyValue(), "a", () => false, ["good morning"]);
    expect(words(off, "good ")).toEqual([]);
  });
  it("keeps each profile apart", async () => {
    const kv = memoryKeyValue();
    await (await Predictor.open(kv, "a", () => true)).learn("tea please");
    expect(words(await Predictor.open(kv, "b", () => true), "tea ")).toEqual([]);
  });
  it("is deleted with the profile", async () => {
    const kv = memoryKeyValue();
    const registry = await ProfileRegistry.open(kv);
    const profile = await registry.create("Sam");
    await (await Predictor.open(kv, profile.id, () => true)).learn("tea please");
    expect(await kv.get(predictKey(profile.id))).toBeDefined();
    await registry.remove(profile.id);
    expect(await kv.get(predictKey(profile.id))).toBeUndefined();
  });
});

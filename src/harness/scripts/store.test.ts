import { describe, expect, it } from "vitest";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { deleteScript, getScript, listScripts, moveStep, saveScript, SCRIPT_LIMITS, scriptsKey } from "./store";

describe("script store", () => {
  it("creates a script, trims it, and drops empty steps", async () => {
    const kv = memoryKeyValue();
    const made = await saveScript("p1", { title: "  Physio  ", steps: ["  Please give me time. ", "", "   ", "My arm is weaker."] }, kv, 100);
    expect(made).toMatchObject({ title: "Physio", steps: ["Please give me time.", "My arm is weaker."], updatedAt: 100 });
    expect(made.id).toMatch(/^s_/);
    expect(await getScript("p1", made.id, kv)).toEqual(made);
    expect(await listScripts("p1", kv)).toEqual([made]);
  });

  it("edits a script in place and moves it to the top", async () => {
    const kv = memoryKeyValue();
    const a = await saveScript("p1", { title: "A", steps: ["one"] }, kv, 1);
    const b = await saveScript("p1", { title: "B", steps: ["two"] }, kv, 2);
    expect((await listScripts("p1", kv)).map((s) => s.title)).toEqual(["B", "A"]);
    const edited = await saveScript("p1", { id: a.id, title: "A2", steps: ["one", "three"], pack: "physio" }, kv, 3);
    expect(edited).toMatchObject({ id: a.id, title: "A2", steps: ["one", "three"], pack: "physio", updatedAt: 3 });
    expect((await listScripts("p1", kv)).map((s) => s.title)).toEqual(["A2", "B"]);
    expect(b.id).not.toBe(a.id);
  });

  it("deletes one script and leaves the rest", async () => {
    const kv = memoryKeyValue();
    const a = await saveScript("p1", { title: "A", steps: ["one"] }, kv);
    const b = await saveScript("p1", { title: "B", steps: ["two"] }, kv);
    await deleteScript("p1", a.id, kv);
    expect((await listScripts("p1", kv)).map((s) => s.id)).toEqual([b.id]);
  });

  it("keeps each profile's scripts apart", async () => {
    const kv = memoryKeyValue();
    await saveScript("p1", { title: "Mine", steps: ["one"] }, kv);
    expect(await listScripts("p2", kv)).toEqual([]);
  });

  it("refuses a script with no title or no steps, or one that is too long", async () => {
    const kv = memoryKeyValue();
    await expect(saveScript("p1", { title: "  ", steps: ["one"] }, kv)).rejects.toThrow();
    await expect(saveScript("p1", { title: "A", steps: [" ", ""] }, kv)).rejects.toThrow();
    await expect(saveScript("p1", { title: "A", steps: ["x".repeat(SCRIPT_LIMITS.step + 1)] }, kv)).rejects.toThrow();
    await expect(saveScript("p1", { title: "A", steps: Array.from({ length: SCRIPT_LIMITS.steps + 1 }, () => "one") }, kv)).rejects.toThrow();
    expect(await listScripts("p1", kv)).toEqual([]);
  });

  it("does not lose scripts saved at the same time", async () => {
    const kv = memoryKeyValue();
    await Promise.all([1, 2, 3, 4].map((n) => saveScript("p1", { title: `S${n}`, steps: ["one"] }, kv)));
    expect(await listScripts("p1", kv)).toHaveLength(4);
  });

  it("skips anything stored that isn't a script", async () => {
    const kv = memoryKeyValue();
    const good = await saveScript("p1", { title: "A", steps: ["one"] }, kv);
    const stored = await kv.get<unknown[]>(scriptsKey("p1"));
    await kv.set(scriptsKey("p1"), [{ nope: true }, ...stored!]);
    expect(await listScripts("p1", kv)).toEqual([good]);
  });

  it("marks a script the AI wrote", async () => {
    const kv = memoryKeyValue();
    const made = await saveScript("p1", { title: "A", steps: ["one"], aiDrafted: true }, kv);
    expect(made.aiDrafted).toBe(true);
  });
});

describe("moveStep", () => {
  it("moves a step up or down and stops at the ends", () => {
    expect(moveStep(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
    expect(moveStep(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(moveStep(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
    expect(moveStep(["a", "b", "c"], 2, 1)).toEqual(["a", "b", "c"]);
  });
});

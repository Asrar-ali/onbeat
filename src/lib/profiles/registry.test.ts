import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { idbKeyValue, memoryKeyValue } from "./kv";
import { pendingKey, queueKey, skippedKey } from "@/lib/learning/keys";
import { DEFAULT_VOICE } from "@/lib/voice/choices";
import { cleanName, openBrowserRegistry, ProfileRegistry, profileVoice } from "./registry";

describe("ProfileRegistry", () => {
  it("starts empty and creates an active profile", async () => {
    const reg = await ProfileRegistry.open(memoryKeyValue(), { now: () => 5 });
    expect(reg.list()).toEqual([]);
    expect(reg.active()).toBeNull();
    const p = await reg.create("  Maya   Lopez ");
    expect(p).toMatchObject({ name: "Maya Lopez", createdAt: 5 });
    expect(reg.active()?.id).toBe(p.id);
  });

  it("refuses a blank name and cuts long ones", async () => {
    const reg = await ProfileRegistry.open(memoryKeyValue());
    await expect(reg.create("   ")).rejects.toThrow();
    expect(cleanName("x".repeat(60))).toHaveLength(40);
  });

  it("keeps each profile's notes apart and survives reopening", async () => {
    const kv = memoryKeyValue();
    const reg = await ProfileRegistry.open(kv);
    const a = await reg.create("A");
    const b = await reg.create("B");
    await reg
      .persistFor(a.id)
      .save({ version: 1, notes: [], phrases: [{ id: "p", text: "Hi", context: { timeOfDay: "morning" }, timesUsed: 1, lastUsed: 1 }] });
    expect(await reg.persistFor(b.id).load()).toBeNull();
    const again = await ProfileRegistry.open(kv);
    expect(again.list().map((p) => p.name)).toEqual(["A", "B"]);
    expect(again.active()?.id).toBe(b.id);
    expect((await again.persistFor(a.id).load())?.phrases[0]?.text).toBe("Hi");
  });

  it("switches, renames and removes", async () => {
    const kv = memoryKeyValue();
    const reg = await ProfileRegistry.open(kv);
    const a = await reg.create("A");
    const b = await reg.create("B");
    await reg.setActive(a.id);
    await reg.rename(a.id, "Anna");
    expect(reg.active()?.name).toBe("Anna");
    await reg.persistFor(a.id).save({ version: 1, notes: [], phrases: [] });
    await reg.remove(a.id);
    expect(reg.list().map((p) => p.id)).toEqual([b.id]);
    expect(reg.active()?.id).toBe(b.id);
    expect(await kv.get(`profile:${a.id}`)).toBeUndefined();
    await reg.remove(b.id);
    expect(reg.active()).toBeNull();
  });

  it("removes a profile's abilities with it", async () => {
    const kv = memoryKeyValue();
    const reg = await ProfileRegistry.open(kv);
    const a = await reg.create("A");
    const b = await reg.create("B");
    await kv.set(`ability:${a.id}`, { v: 1 });
    await kv.set(`ability:${b.id}`, { v: 1 });
    await reg.remove(a.id);
    expect(await kv.get(`ability:${a.id}`)).toBeUndefined();
    expect(await kv.get(`ability:${b.id}`)).toEqual({ v: 1 });
  });

  it("removes a profile's first-day record with it", async () => {
    const kv = memoryKeyValue();
    const reg = await ProfileRegistry.open(kv);
    const a = await reg.create("A");
    const b = await reg.create("B");
    await kv.set(`first-day:${a.id}`, "2026-11-01");
    await kv.set(`first-day:${b.id}`, "2026-11-02");
    await reg.remove(a.id);
    expect(await kv.get(`first-day:${a.id}`)).toBeUndefined();
    expect(await kv.get(`first-day:${b.id}`)).toBe("2026-11-02");
  });

  it("removes a profile's scripts with it", async () => {
    const kv = memoryKeyValue();
    const reg = await ProfileRegistry.open(kv);
    const a = await reg.create("A");
    const b = await reg.create("B");
    await kv.set(`scripts:${a.id}`, [{ id: "s1" }]);
    await kv.set(`scripts:${b.id}`, [{ id: "s2" }]);
    await reg.remove(a.id);
    expect(await kv.get(`scripts:${a.id}`)).toBeUndefined();
    expect(await kv.get(`scripts:${b.id}`)).toEqual([{ id: "s2" }]);
  });

  it("gives a clashing name a number", async () => {
    const reg = await ProfileRegistry.open(memoryKeyValue());
    await reg.create("Maya");
    expect(reg.uniqueName("Maya")).toBe("Maya (2)");
    await reg.create("Maya (2)");
    expect(reg.uniqueName("maya")).toBe("maya (3)");
    expect(reg.uniqueName("Tom")).toBe("Tom");
  });

  it("drops the old single snapshot", async () => {
    const kv = memoryKeyValue();
    await kv.set("snapshot", { version: 1, notes: [], phrases: [] });
    const reg = await ProfileRegistry.open(kv);
    expect(reg.list()).toEqual([]);
    expect(await kv.get("snapshot")).toBeUndefined();
  });

  it("works on IndexedDB and reports durable storage", async () => {
    const reg = await openBrowserRegistry();
    expect(reg.durable).toBe(true);
    await reg.create("Idb");
    const again = await ProfileRegistry.open(idbKeyValue());
    expect(again.list().some((p) => p.name === "Idb")).toBe(true);
  });
});

describe("ProfileRegistry learning data", () => {
  it("deleting a profile deletes its learning data too", async () => {
    const kv = memoryKeyValue();
    const reg = await ProfileRegistry.open(kv);
    const p = await reg.create("Priya");
    for (const key of [queueKey(p.id), pendingKey(p.id), skippedKey(p.id)]) await kv.set(key, ["x"]);
    expect(reg.keyValue).toBe(kv);
    await reg.remove(p.id);
    for (const key of [queueKey(p.id), pendingKey(p.id), skippedKey(p.id)]) expect(await kv.get(key)).toBeUndefined();
  });
});

describe("ProfileRegistry learning data in flight", () => {
  it("a queue or suggestion list opened before a profile was deleted never writes it back", async () => {
    const { LearningQueue } = await import("@/lib/learning/queue");
    const { PendingStore } = await import("@/lib/learning/pending");
    const kv = memoryKeyValue();
    const reg = await ProfileRegistry.open(kv);
    const p = await reg.create("Priya");
    const queue = await LearningQueue.open(kv, p.id);
    const pending = await PendingStore.open(kv, p.id);
    await reg.remove(p.id);
    await queue.add({ id: "l1", speaker: "partner", text: "hi", at: Date.now() });
    await pending.merge([{ id: "s1", action: "add", draft: { kind: "routine", text: "I swim on Fridays." }, sources: [], createdAt: 1 }], []);
    for (const key of [queueKey(p.id), pendingKey(p.id)]) expect(await kv.get(key)).toBeUndefined();
  });
});

describe("voice", () => {
  it("keeps a profile's voice, and uses the default when none is stored", async () => {
    const kv = memoryKeyValue();
    const r = await ProfileRegistry.open(kv);
    const tom = await r.create("Tom", { gender: "male", accent: "canadian", style: "warm", speed: "normal", v: 2 });
    const maya = await r.create("Maya");
    expect(profileVoice(r.list().find((p) => p.id === tom.id))).toEqual({ gender: "male", accent: "canadian", style: "warm", speed: "normal", v: 2 });
    expect(profileVoice(r.list().find((p) => p.id === maya.id))).toEqual(DEFAULT_VOICE);
    await r.setVoice(maya.id, { gender: "female", accent: "british", style: "bright", speed: "faster", v: 2 });
    const reopened = await ProfileRegistry.open(kv);
    expect(profileVoice(reopened.list().find((p) => p.id === maya.id))?.style).toBe("bright");
  });

  it("saves and reloads the engine in a profile's voice, and no engine means the voice server", async () => {
    const kv = memoryKeyValue();
    const r = await ProfileRegistry.open(kv);
    const tom = await r.create("Tom", { ...DEFAULT_VOICE, engine: "on-device-ai" });
    const maya = await r.create("Maya", DEFAULT_VOICE);
    await r.setVoice(maya.id, { ...DEFAULT_VOICE, engine: "device" });
    const reopened = await ProfileRegistry.open(kv);
    expect(profileVoice(reopened.list().find((p) => p.id === tom.id))).toEqual({ ...DEFAULT_VOICE, engine: "on-device-ai" });
    expect(profileVoice(reopened.list().find((p) => p.id === maya.id)).engine).toBe("device");
    await reopened.setVoice(maya.id, DEFAULT_VOICE);
    expect(profileVoice((await ProfileRegistry.open(kv)).list().find((p) => p.id === maya.id))).not.toHaveProperty("engine");
  });

  it("moves a stored Kokoro choice to the nearest Chatterbox voice", () => {
    const old = { gender: "male", accent: "american", style: "calm", speed: "slower" } as unknown as import("@/lib/voice/choices").VoiceChoice;
    expect(profileVoice({ id: "x", name: "X", createdAt: 0, voice: old })).toEqual({ gender: "male", accent: "american", style: "deep", speed: "slower", v: 2 });
  });

  it("treats a stored value that isn't a valid choice as the default", () => {
    const odd = { gender: "male", accent: "british", style: "deep", speed: "normal" } as unknown as import("@/lib/voice/choices").VoiceChoice;
    expect(profileVoice({ id: "x", name: "X", createdAt: 0, voice: odd })).toEqual(DEFAULT_VOICE);
  });
});

describe("deleting a profile forgets everything kept under its id", () => {
  it("leaves no key in the profile store, sessionStorage or localStorage for that id, and keeps the other profile's", async () => {
    const { saveEmergency } = await import("@/harness/emergency/store");
    const { appendLedger, hashText, setKeepMyWords } = await import("@/harness/ledger/ledger");
    const { saveEnergy, saveAbility, firstDay } = await import("@/harness/ability/store");
    const { agentSessionKey } = await import("@/harness/client/session-key");
    const { saveSession, loadSession } = await import("@/lib/conversation/restore");
    sessionStorage.clear();
    localStorage.clear();
    const kv = memoryKeyValue();
    const reg = await ProfileRegistry.open(kv);
    const a = await reg.create("A");
    const b = await reg.create("B");
    for (const p of [a, b]) {
      await saveEmergency(p.id, { message: "Help me.", contacts: [{ name: "Sam", phone: "+1 555 0100" }] }, kv);
      await setKeepMyWords(p.id, true, kv);
      await appendLedger(p.id, { at: 1, kind: "spoken", how: "typed", aiDrafted: false, textHash: await hashText("hi"), text: "hi" }, kv);
      await saveEnergy(p.id, "2026-11-01", "low", kv);
      await saveEnergy(p.id, "2026-11-02", "good", kv);
      await saveAbility(p.id, { v: 1, typing: "fluent", hands: "two", speech: "none", hearing: "full", vision: "full", reading: "full", input: "switch" }, kv);
      await firstDay(p.id, "2026-11-01", kv);
      await kv.set(agentSessionKey(p.id), { messages: ["private"] });
      await kv.set(`profile:${p.id}`, { notes: [] });
      sessionStorage.setItem(`onbeat:energy-skipped:${p.id}`, "2026-11-02");
      localStorage.setItem(`something:${p.id}`, "x");
    }
    saveSession({ v: 1, savedAt: Date.now(), profileId: a.id, lines: [{ who: "user", text: "private words", at: 1 }] }, Date.now());

    await reg.remove(a.id);

    const left = (await kv.keys?.()) ?? [];
    expect(left.filter((k) => k.includes(a.id))).toEqual([]);
    expect(left.filter((k) => k.includes(b.id)).length).toBeGreaterThanOrEqual(8);
    expect(Object.keys(sessionStorage).filter((k) => k.includes(a.id))).toEqual([]);
    expect(Object.keys(localStorage).filter((k) => k.includes(a.id))).toEqual([]);
    expect(sessionStorage.getItem(`onbeat:energy-skipped:${b.id}`)).toBe("2026-11-02");
    expect(localStorage.getItem(`something:${b.id}`)).toBe("x");
    expect(loadSession(Date.now())).toBeNull();
  });

  it("keeps another profile's saved conversation", async () => {
    const { saveSession, loadSession } = await import("@/lib/conversation/restore");
    sessionStorage.clear();
    const reg = await ProfileRegistry.open(memoryKeyValue());
    const a = await reg.create("A");
    const b = await reg.create("B");
    saveSession({ v: 1, savedAt: Date.now(), profileId: b.id, lines: [{ who: "user", text: "keep", at: 1 }] }, Date.now());
    await reg.remove(a.id);
    expect(loadSession(Date.now())?.profileId).toBe(b.id);
  });
});

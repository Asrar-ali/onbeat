import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { appendLedger, hashText, setKeepMyWords } from "@/harness/ledger/ledger";
import { logEvent } from "@/lib/metrics/log";
import { clearEvents, readEvents } from "@/lib/metrics/store";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { forgetSettings, getSettings, setOffTheRecord } from "@/lib/settings";
import { clearCapacityChanges, readCapacityChanges, recordCapacityMode } from "./capacity-log";
import { buildStudyExport, collectStudyExport } from "./export";
import { joinStudy, leaveStudy } from "./membership";
import { consentVersion, forgetStudy, getStudy, isStudyCode, normalizeStudyCode } from "./study";

const T0 = Date.UTC(2026, 10, 2, 12, 0, 0);

beforeEach(async () => {
  localStorage.clear();
  forgetSettings();
  forgetStudy();
  await clearEvents();
});

describe("study code", () => {
  it("is trimmed and upper-cased, and must be 3 to 24 letters, numbers or dashes", () => {
    expect(normalizeStudyCode("  klarner-01 ")).toBe("KLARNER-01");
    expect(isStudyCode("KLARNER-01")).toBe(true);
    expect(isStudyCode("AB")).toBe(false);
    expect(isStudyCode("HAS SPACE")).toBe(false);
    expect(isStudyCode("<script>")).toBe(false);
    expect(isStudyCode("A".repeat(25))).toBe(false);
  });
});

describe("joining and leaving", () => {
  it("is not in a study until joined; joining keeps the code, the time and the consent version, and turns timing stats on", () => {
    expect(getStudy()).toBeNull();
    const s = joinStudy("klarner-01", T0);
    expect(s).toEqual({ code: "KLARNER-01", joinedAt: T0, consentVersion: consentVersion() });
    expect(consentVersion()).toMatch(/^2026-11-b-/);
    expect(getStudy()).toEqual(s);
    expect(getSettings().metricsLog).toBe(true);
    forgetStudy();
    expect(getStudy()).toEqual(s);
  });

  it("refuses a code that is not a code", () => {
    expect(() => joinStudy("no", T0)).toThrow();
    expect(getStudy()).toBeNull();
  });

  it("tags timing events with the code while joined, and not before", async () => {
    logEvent({ type: "audio_start", at: T0 - 5 });
    expect(await readEvents()).toEqual([]);
    joinStudy("KLARNER-01", T0);
    logEvent({ type: "audio_start", at: T0 + 1 });
    logEvent({ type: "reply_chosen", at: T0 + 2, index: 1, mode: "accepted" });
    expect(await readEvents()).toEqual([
      { type: "audio_start", at: T0 + 1, study: "KLARNER-01" },
      { type: "reply_chosen", at: T0 + 2, index: 1, mode: "accepted", study: "KLARNER-01" },
    ]);
  });

  it("leaving removes the tag from events already kept, and keeps the stats when asked to", async () => {
    joinStudy("KLARNER-01", T0);
    logEvent({ type: "audio_start", at: T0 + 1 });
    recordCapacityMode("simple", T0 + 2);
    await leaveStudy({ deleteStats: false });
    expect(getStudy()).toBeNull();
    expect(localStorage.getItem("onbeat:study")).toBeNull();
    expect(await readEvents()).toEqual([{ type: "audio_start", at: T0 + 1 }]);
    expect(readCapacityChanges()).toEqual([]);
    logEvent({ type: "audio_start", at: T0 + 3 });
    expect((await readEvents()).every((e) => !("study" in e))).toBe(true);
  });

  it("leaving deletes the stats kept during the study when asked, and leaves earlier stats alone", async () => {
    localStorage.setItem("onbeat:metrics", "on");
    forgetSettings();
    logEvent({ type: "floor_used", at: T0 - 50 });
    joinStudy("KLARNER-01", T0);
    logEvent({ type: "audio_start", at: T0 + 1 });
    await leaveStudy({ deleteStats: true });
    expect(await readEvents()).toEqual([{ type: "floor_used", at: T0 - 50 }]);
  });

  it("keeps nothing while the conversation is off the record", async () => {
    joinStudy("KLARNER-01", T0);
    setOffTheRecord(true);
    logEvent({ type: "audio_start", at: T0 + 1 });
    recordCapacityMode("minimal", T0 + 2);
    expect(await readEvents()).toEqual([]);
    expect(readCapacityChanges()).toEqual([]);
  });
});

describe("timing stats around a study", () => {
  it("leaving puts timing stats back the way they were when the person joined", async () => {
    expect(getSettings().metricsLog).toBe(false);
    joinStudy("KLARNER-01", T0);
    expect(getSettings().metricsLog).toBe(true);
    await leaveStudy({ deleteStats: false });
    expect(getSettings().metricsLog).toBe(false);
  });

  it("leaves them on when they were already on before joining", async () => {
    localStorage.setItem("onbeat:metrics", "on");
    forgetSettings();
    joinStudy("KLARNER-01", T0);
    await leaveStudy({ deleteStats: false });
    expect(getSettings().metricsLog).toBe(true);
  });

  it("forgets what it saved about the setting once the person has left", async () => {
    joinStudy("KLARNER-01", T0);
    await leaveStudy({ deleteStats: true });
    expect(getSettings().metricsLog).toBe(false);
    expect(localStorage.getItem("onbeat:study-metrics-before")).toBeNull();
  });
});

describe("capacity mode changes", () => {
  it("are kept only while in a study, only when the mode changes, with a time and a mode", () => {
    recordCapacityMode("full", T0);
    expect(readCapacityChanges()).toEqual([]);
    joinStudy("KLARNER-01", T0);
    recordCapacityMode("full", T0 + 1);
    recordCapacityMode("full", T0 + 2);
    recordCapacityMode("minimal", T0 + 3);
    expect(readCapacityChanges()).toEqual([
      { at: T0 + 1, mode: "full" },
      { at: T0 + 3, mode: "minimal" },
    ]);
    clearCapacityChanges();
    expect(readCapacityChanges()).toEqual([]);
  });
});

/** Every string anywhere in the value, with where it is. */
function strings(value: unknown, path = ""): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${path}[${i}]`));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => strings(v, `${path}.${k}`));
  return [];
}

describe("the export", () => {
  async function setUp() {
    const kv = memoryKeyValue();
    await setKeepMyWords("p1", true, kv);
    const words = "I have chest pain and I need my medication now please";
    await appendLedger("p1", { at: T0 - 10, kind: "spoken", how: "typed", aiDrafted: false, textHash: await hashText("before"), text: "before the study" }, kv);
    await appendLedger("p1", { at: T0 + 10, kind: "spoken", how: "picked", aiDrafted: true, textHash: await hashText(words), text: words }, kv);
    await appendLedger("p1", { at: T0 + 20, kind: "action", how: "agent-approved", aiDrafted: true, tool: "calendar.add_event", textHash: await hashText("x"), text: "Dentist on Friday at three" }, kv);
    joinStudy("KLARNER-01", T0);
    logEvent({ type: "partner_turn_end", at: T0 + 100 });
    logEvent({ type: "reply_chosen", at: T0 + 2100, index: 0, mode: "accepted" });
    logEvent({ type: "audio_start", at: T0 + 2600 });
    recordCapacityMode("simple", T0 + 50);
    recordCapacityMode("minimal", T0 + 5000);
    return kv;
  }

  it("holds the study, timing events, capacity changes, the ability profile and ledger entries with no text", async () => {
    const kv = await setUp();
    const out = await collectStudyExport({ profileId: "p1", kv, ability: { ...DEFAULT_ABILITY, hands: "left" }, now: T0 + 9000 });
    expect(out).toEqual({
      v: 1,
      kind: "onbeat-study",
      study: { code: "KLARNER-01", joinedAt: T0, consentVersion: "2026-11-b-none" },
      exportedAt: T0 + 9000,
      events: [
        { type: "partner_turn_end", at: T0 + 100 },
        { type: "reply_chosen", at: T0 + 2100, index: 0, mode: "accepted" },
        { type: "audio_start", at: T0 + 2600 },
      ],
      capacityChanges: [
        { at: T0 + 50, mode: "simple" },
        { at: T0 + 5000, mode: "minimal" },
      ],
      ability: { ...DEFAULT_ABILITY, hands: "left" },
      ledger: [
        { at: T0 + 10, kind: "spoken", how: "picked", aiDrafted: true },
        { at: T0 + 20, kind: "action", how: "agent-approved", aiDrafted: true, tool: "calendar.add_event" },
      ],
    });
  });

  it("has no string longer than 40 characters except consentVersion, and nothing anyone said", async () => {
    const kv = await setUp();
    const out = await collectStudyExport({ profileId: "p1", kv, ability: DEFAULT_ABILITY, now: T0 + 9000 });
    const json = JSON.stringify(out);
    for (const [path, value] of strings(out)) {
      if (path === ".study.consentVersion") continue;
      expect(value.length, `${path} is ${value.length} characters`).toBeLessThanOrEqual(40);
    }
    expect(json).not.toMatch(/chest pain|medication|Dentist|before the study/);
    expect(json).not.toMatch(/[0-9a-f]{64}/);
    expect(json).not.toContain('"text"');
    expect(json).not.toContain("textHash");
  });

  it("drops anything that is not an allowed field or value, whatever is passed in", () => {
    const out = buildStudyExport({
      study: { code: "KLARNER-01", joinedAt: T0, consentVersion: consentVersion() },
      events: [
        { type: "audio_start", at: T0 + 1, study: "KLARNER-01", text: "secret" } as never,
        { type: "audio_start", at: T0 + 2, study: "OTHER-CODE" },
        { type: "audio_start", at: T0 + 3 },
      ],
      capacityChanges: [{ at: T0 + 1, mode: "simple", note: "secret" } as never],
      ability: { ...DEFAULT_ABILITY, typing: "my password is hunter2" } as never,
      ledger: [
        { at: T0 + 1, kind: "spoken", how: "typed", aiDrafted: false, textHash: "a".repeat(64), text: "secret", tool: "x".repeat(200) },
        { at: T0 + 2, kind: "action", how: "quick", aiDrafted: false, textHash: "b".repeat(64), tool: "Book a table for four people at eight" },
      ],
      now: T0 + 10,
    });
    expect(out.events).toEqual([{ type: "audio_start", at: T0 + 1 }]);
    expect(out.capacityChanges).toEqual([{ at: T0 + 1, mode: "simple" }]);
    expect(out.ability).toEqual(DEFAULT_ABILITY);
    expect(out.ledger).toEqual([
      { at: T0 + 1, kind: "spoken", how: "typed", aiDrafted: false },
      { at: T0 + 2, kind: "action", how: "quick", aiDrafted: false },
    ]);
    expect(JSON.stringify(out)).not.toMatch(/secret|hunter2/);
  });
});

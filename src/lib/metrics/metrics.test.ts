import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { classifyChoice, ShownReplies } from "./classify";
import { summarize } from "./derive";
import { EVENT_TYPES, sanitizeEvent, type MetricEvent } from "./events";
import { logEvent } from "./log";
import { clearEvents, readEvents } from "./store";
import { forgetSettings, getSettings, setMetricsLog, setOffTheRecord } from "@/lib/settings";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 9, 27, 12, 0, 0);

beforeEach(async () => {
  localStorage.clear();
  forgetSettings();
  await clearEvents();
});

describe("logging is off by default", () => {
  it("is off for someone who never chose, and nothing is written", async () => {
    expect(getSettings().metricsLog).toBe(false);
    logEvent({ type: "partner_turn_end", at: NOW });
    logEvent({ type: "audio_start", at: NOW + 900 });
    expect(await readEvents()).toEqual([]);
  });

  it("writes once the user turns it on", async () => {
    setMetricsLog(true);
    logEvent({ type: "partner_turn_end", at: NOW });
    expect(await readEvents()).toEqual([{ type: "partner_turn_end", at: NOW }]);
    expect(localStorage.getItem("onbeat:metrics")).toBe("on");
  });

  it("stops again when turned off, and while a conversation is off the record", async () => {
    setMetricsLog(true);
    setOffTheRecord(true);
    logEvent({ type: "floor_used", at: NOW });
    setOffTheRecord(false);
    setMetricsLog(false);
    logEvent({ type: "floor_used", at: NOW + 1 });
    expect(await readEvents()).toEqual([]);
    expect(localStorage.getItem("onbeat:metrics")).toBeNull();
  });
});

describe("no event carries text", () => {
  const all: MetricEvent[] = [
    { type: "partner_turn_end", at: NOW },
    { type: "replies_shown", at: NOW + 500 },
    { type: "reply_chosen", at: NOW + 2000, index: 1, mode: "accepted" },
    { type: "reply_chosen", at: NOW + 3000, index: null, mode: "typed" },
    { type: "floor_used", at: NOW + 4000 },
    { type: "audio_start", at: NOW + 4500 },
  ];

  it("keeps only timestamps, an index and a mode, whatever else is passed in", () => {
    const sneaky = { type: "reply_chosen", at: NOW, index: 0, mode: "typed", text: "I have chest pain", reply: "Yes", note: "x" };
    expect(sanitizeEvent(sneaky)).toEqual({ type: "reply_chosen", at: NOW, index: 0, mode: "typed" });
    expect(sanitizeEvent({ type: "partner_turn_end", at: NOW, text: "What size?" })).toEqual({ type: "partner_turn_end", at: NOW });
  });

  it("refuses anything that is not one of the five events with a real timestamp", () => {
    expect(sanitizeEvent({ type: "line_spoken", at: NOW, text: "hello" })).toBeNull();
    expect(sanitizeEvent({ type: "audio_start", at: "yesterday" })).toBeNull();
    expect(sanitizeEvent({ type: "reply_chosen", at: NOW, index: 1, mode: "I said hello" })).toBeNull();
    expect(sanitizeEvent({ type: "reply_chosen", at: NOW, index: "1", mode: "typed" })).toBeNull();
    expect(sanitizeEvent(null)).toBeNull();
    expect(EVENT_TYPES).toEqual(["partner_turn_end", "replies_shown", "reply_chosen", "floor_used", "audio_start"]);
  });

  it("stores exactly the allowed fields, so every stored value is a number, an event name or a mode", async () => {
    setMetricsLog(true);
    for (const e of all) logEvent({ ...e, text: "private words", transcript: "more" } as unknown as MetricEvent);
    const stored = await readEvents();
    expect(stored).toHaveLength(all.length);
    for (const e of stored) {
      const allowed = e.type === "reply_chosen" ? ["type", "at", "index", "mode"] : ["type", "at"];
      expect(Object.keys(e).sort()).toEqual([...allowed].sort());
      for (const [k, v] of Object.entries(e)) {
        if (k === "type") expect(EVENT_TYPES).toContain(v);
        else if (k === "mode") expect(["typed", "edited", "accepted"]).toContain(v);
        else expect(v === null || typeof v === "number").toBe(true);
      }
    }
    expect(JSON.stringify(stored)).not.toMatch(/private|more/);
  });

  it("classifies a line without keeping it", () => {
    const result = classifyChoice("Large, please.", ["Large, please.", "Medium"]);
    expect(Object.values(result).every((v) => v === null || typeof v === "number" || ["typed", "edited", "accepted"].includes(v))).toBe(true);
  });
});

describe("classifyChoice", () => {
  const replies = ["Large, please.", "Can I have a medium?", "No thanks, just water."];

  it("is accepted when the line is a shown reply, ignoring case and punctuation", () => {
    expect(classifyChoice("Large, please.", replies)).toEqual({ index: 0, mode: "accepted" });
    expect(classifyChoice("  can I have a MEDIUM  ", replies)).toEqual({ index: 1, mode: "accepted" });
  });

  it("is edited when most of a shown reply's words are still there", () => {
    expect(classifyChoice("No thanks, just water please", replies)).toEqual({ index: 2, mode: "edited" });
  });

  it("is edited when words are added to a reply or cut from it", () => {
    expect(classifyChoice("Large, please, and a straw", replies)).toEqual({ index: 0, mode: "edited" });
    expect(classifyChoice("No thanks", replies)).toEqual({ index: 2, mode: "edited" });
  });

  it("is typed when only a word or so is shared", () => {
    expect(classifyChoice("Yes, I do have a pain", ["Yes."])).toEqual({ index: null, mode: "typed" });
    expect(classifyChoice("I have a large pain", replies)).toEqual({ index: null, mode: "typed" });
  });

  it("is typed when it matches no shown reply, with no index", () => {
    expect(classifyChoice("My stomach hurts", replies)).toEqual({ index: null, mode: "typed" });
    expect(classifyChoice("Hello", [])).toEqual({ index: null, mode: "typed" });
  });
});

describe("ShownReplies", () => {
  it("recognises an edit of a reply that has since been replaced, with its original place", () => {
    const shown = new ShownReplies();
    shown.add(["Large, please.", "Medium, please."]);
    shown.add(["Medium, please.", "Do you have oat milk?"]);
    expect(shown.classify("Large, please, and a straw")).toEqual({ index: 0, mode: "edited" });
    expect(shown.classify("Do you have oat milk?")).toEqual({ index: 1, mode: "accepted" });
  });

  it("forgets everything on reset", () => {
    const shown = new ShownReplies();
    shown.add(["Large, please."]);
    shown.reset();
    expect(shown.classify("Large, please.")).toEqual({ index: null, mode: "typed" });
  });
});

const turn = (at: number): MetricEvent => ({ type: "partner_turn_end", at });
const chosen = (at: number, mode: "typed" | "edited" | "accepted", index: number | null = null): MetricEvent => ({ type: "reply_chosen", at, index, mode });
const audio = (at: number): MetricEvent => ({ type: "audio_start", at });

describe("medians compute over 7 days", () => {
  it("takes the median time from the partner's turn end to audio start, over the last 7 days only", () => {
    const events: MetricEvent[] = [
      // Eight days ago: outside the window, however slow.
      turn(NOW - 8 * DAY), chosen(NOW - 8 * DAY + 60_000, "typed"), audio(NOW - 8 * DAY + 61_000),
      // Inside: 2.0 s, 6.0 s, 4.0 s.
      turn(NOW - 3 * DAY), chosen(NOW - 3 * DAY + 1500, "accepted", 0), audio(NOW - 3 * DAY + 2000),
      turn(NOW - 2 * DAY), chosen(NOW - 2 * DAY + 5000, "typed"), audio(NOW - 2 * DAY + 6000),
      turn(NOW - 1 * DAY), chosen(NOW - 1 * DAY + 3500, "edited", 1), audio(NOW - 1 * DAY + 4000),
    ];
    const s = summarize(events, NOW);
    expect(s.medianTimeToSpeakMs).toBe(4000);
    expect(s.timeToSpeakSamples).toBe(3);
    expect(s.spokenLines).toBe(3);
  });

  it("averages the middle two when there is an even number of turns", () => {
    const events = [
      turn(NOW - 5000), chosen(NOW - 4000, "accepted", 0), audio(NOW - 3000),
      turn(NOW - 2000), chosen(NOW - 1500, "accepted", 0), audio(NOW - 500),
    ];
    // 2000 ms and 1500 ms.
    expect(summarize(events, NOW).medianTimeToSpeakMs).toBe(1750);
  });

  it("counts a turn once: a second line for the same turn is not another sample", () => {
    const events = [
      turn(NOW - 20_000), chosen(NOW - 18_000, "accepted", 0), audio(NOW - 17_000),
      chosen(NOW - 10_000, "typed"), audio(NOW - 9_000),
    ];
    const s = summarize(events, NOW);
    expect(s.timeToSpeakSamples).toBe(1);
    expect(s.medianTimeToSpeakMs).toBe(3000);
    expect(s.spokenLines).toBe(2);
  });

  it("leaves floor lines and lines with no turn before them out of the time", () => {
    const events: MetricEvent[] = [
      chosen(NOW - 30_000, "typed"), audio(NOW - 29_000),
      turn(NOW - 10_000), { type: "floor_used", at: NOW - 9_000 }, audio(NOW - 8_900),
    ];
    const s = summarize(events, NOW);
    expect(s.medianTimeToSpeakMs).toBeNull();
    expect(s.spokenLines).toBe(1);
  });

  it("gives selections per spoken line, and the share typed, edited and accepted", () => {
    const events = [
      turn(NOW - 90_000), chosen(NOW - 89_000, "accepted", 0), audio(NOW - 88_900),
      turn(NOW - 70_000), chosen(NOW - 69_000, "accepted", 1), chosen(NOW - 68_000, "edited", 2), audio(NOW - 67_900),
      turn(NOW - 50_000), chosen(NOW - 49_000, "typed"), audio(NOW - 48_900),
      turn(NOW - 30_000), chosen(NOW - 29_000, "accepted", 0), audio(NOW - 28_900),
    ];
    const s = summarize(events, NOW);
    expect(s.spokenLines).toBe(4);
    expect(s.selections).toBe(5);
    expect(s.selectionsPerLine).toBe(1.25);
    // The mode of the pick that was spoken.
    expect(s.share).toEqual({ typed: 0.25, edited: 0.25, accepted: 0.5 });
  });

  it("is empty, not zero, with no data", () => {
    expect(summarize([], NOW)).toEqual({
      medianTimeToSpeakMs: null,
      timeToSpeakSamples: 0,
      spokenLines: 0,
      selections: 0,
      selectionsPerLine: null,
      share: null,
    });
  });
});

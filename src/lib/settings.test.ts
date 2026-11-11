// This file tests the real defaults, including the pause after a select.
(globalThis as { realSelectPause?: boolean }).realSelectPause = true;
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cloudCaptionsActive,
  confirmPrivacyChoices,
  forgetSettings,
  getSettings,
  learningTold,
  markLearningTold,
  setAutoHold,
  setBuzz,
  buzzNow,
  setCaptionSize,
  setCloudCaptions,
  setDigitKeys,
  setFloorTone,
  setJoinLines,
  setLearning,
  setOffTheRecord,
  legacySimpleLanguage,
  setTheme,
  subscribeSettings,
} from "./settings";

afterEach(() => {
  localStorage.clear();
  forgetSettings();
  delete document.documentElement.dataset.theme;
});

describe("settings", () => {
  it("new users default captions and learning off", () => {
    expect(getSettings()).toEqual({
      theme: "system",
      digitKeys: true,
      cloudCaptions: false,
      learning: false,
      joinLines: true,
      captionSize: "m",
      floorTone: "polite",
      autoHold: false,
      buzz: false,
      metricsLog: false,
      privacyChoicesAsked: false,
      scanMode: "auto",
      scanMs: 1500,
      dwellMs: 800,
      longPressMs: 1000,
      selectDebounceMs: 250,
      pictures: false,
      offTheRecord: false,
    });
  });

  it("stored values survive the new fields (migration)", () => {
    // What an earlier version left behind: every choice it could save, and none of the new ones.
    localStorage.setItem("onbeat:theme", "contrast");
    localStorage.setItem("onbeat:digit-keys", "off");
    localStorage.setItem("onbeat:cloud-captions", "on");
    localStorage.setItem("onbeat:learning", "off");
    localStorage.setItem("onbeat:join-lines", "off");
    localStorage.setItem("onbeat:learning-told", "yes");
    expect(getSettings()).toEqual({
      theme: "contrast",
      digitKeys: false,
      cloudCaptions: true,
      learning: false,
      joinLines: false,
      captionSize: "m",
      floorTone: "polite",
      autoHold: false,
      buzz: false,
      metricsLog: false,
      privacyChoicesAsked: false,
      scanMode: "auto",
      scanMs: 1500,
      dwellMs: 800,
      longPressMs: 1000,
      selectDebounceMs: 250,
      pictures: false,
      offTheRecord: false,
    });
    expect(learningTold()).toBe(true);
    // Reading the settings changed nothing in storage.
    expect(localStorage.length).toBe(6);
  });

  it("reads a stored choice of on for notes, which earlier versions never saved", () => {
    localStorage.setItem("onbeat:learning", "on");
    expect(getSettings().learning).toBe(true);
  });

  it("saves cloud captions as on or off, and a new user has made no choice", () => {
    expect(localStorage.getItem("onbeat:cloud-captions")).toBeNull();
    setCloudCaptions(true);
    expect(localStorage.getItem("onbeat:cloud-captions")).toBe("on");
    forgetSettings();
    expect(getSettings().cloudCaptions).toBe(true);
    setCloudCaptions(false);
    expect(localStorage.getItem("onbeat:cloud-captions")).toBe("off");
    forgetSettings();
    expect(getSettings().cloudCaptions).toBe(false);
  });

  it("keeps pauses in one line for someone whose saved settings predate it", () => {
    localStorage.setItem("onbeat:learning", "off");
    localStorage.setItem("onbeat:digit-keys", "off");
    expect(getSettings().joinLines).toBe(true);
  });

  it("saves keeping pauses in one line turned off, and forgets it when turned back on", () => {
    setJoinLines(false);
    expect(localStorage.getItem("onbeat:join-lines")).toBe("off");
    forgetSettings();
    expect(getSettings().joinLines).toBe(false);
    setJoinLines(true);
    expect(localStorage.getItem("onbeat:join-lines")).toBeNull();
    expect(getSettings().joinLines).toBe(true);
  });

  it("saves learning as on or off", () => {
    setLearning(true);
    expect(localStorage.getItem("onbeat:learning")).toBe("on");
    forgetSettings();
    expect(getSettings().learning).toBe(true);
    setLearning(false);
    expect(localStorage.getItem("onbeat:learning")).toBe("off");
    forgetSettings();
    expect(getSettings().learning).toBe(false);
  });

  it("saves the caption size, the floor tone and auto-hold, and forgets a choice that matches the default", () => {
    setCaptionSize("xl");
    setFloorTone("casual");
    setAutoHold(true);
    forgetSettings();
    expect(getSettings()).toMatchObject({ captionSize: "xl", floorTone: "casual", autoHold: true });
    setCaptionSize("m");
    setFloorTone("polite");
    setAutoHold(false);
    expect(localStorage.getItem("onbeat:caption-size")).toBeNull();
    expect(localStorage.getItem("onbeat:floor-tone")).toBeNull();
    expect(localStorage.getItem("onbeat:auto-hold")).toBeNull();
  });

  it("only reads the old Fewer, simpler replies choice, which now lives in the ability profile", () => {
    expect(legacySimpleLanguage()).toBe(false);
    localStorage.setItem("onbeat:simple-language", "on");
    expect(legacySimpleLanguage()).toBe(true);
    expect(getSettings()).not.toHaveProperty("simpleLanguage");
    expect(localStorage.getItem("onbeat:simple-language")).toBe("on");
  });

  it("ignores an unknown saved caption size or floor tone", () => {
    localStorage.setItem("onbeat:caption-size", "huge");
    localStorage.setItem("onbeat:floor-tone", "rude");
    expect(getSettings()).toMatchObject({ captionSize: "m", floorTone: "polite" });
  });

  it("changes both privacy choices and records the question as asked in one step", () => {
    const cb = vi.fn();
    subscribeSettings(cb);
    confirmPrivacyChoices({ cloudCaptions: true, learning: false });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(getSettings()).toMatchObject({ cloudCaptions: true, learning: false, privacyChoicesAsked: true });
    forgetSettings();
    expect(getSettings()).toMatchObject({ cloudCaptions: true, learning: false, privacyChoicesAsked: true });
  });

  it("keeps off the record to this page: it is never saved", () => {
    setOffTheRecord(true);
    expect(getSettings().offTheRecord).toBe(true);
    expect(localStorage.length).toBe(0);
    forgetSettings();
    expect(getSettings().offTheRecord).toBe(false);
  });

  it("sends nothing to the cloud for captions while off the record, whatever is saved", () => {
    setCloudCaptions(true);
    expect(cloudCaptionsActive()).toBe(true);
    setOffTheRecord(true);
    expect(cloudCaptionsActive()).toBe(false);
    expect(getSettings().cloudCaptions).toBe(true);
  });

  it("remembers that the user was told about suggested notes", () => {
    expect(learningTold()).toBe(false);
    markLearningTold();
    expect(learningTold()).toBe(true);
    expect(localStorage.getItem("onbeat:learning-told")).toBe("yes");
  });

  it("saves a theme and applies it to the page", () => {
    setTheme("contrast");
    expect(localStorage.getItem("onbeat:theme")).toBe("contrast");
    expect(document.documentElement.dataset.theme).toBe("contrast");
    expect(getSettings().theme).toBe("contrast");
  });

  it("goes back to following the system by removing the page theme", () => {
    setTheme("dark");
    setTheme("system");
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(getSettings().theme).toBe("system");
  });

  it("ignores an unknown saved theme", () => {
    localStorage.setItem("onbeat:theme", "sepia");
    expect(getSettings().theme).toBe("system");
  });

  it("saves the number-key choice", () => {
    setDigitKeys(false);
    expect(localStorage.getItem("onbeat:digit-keys")).toBe("off");
    expect(getSettings().digitKeys).toBe(false);
  });

  it("tells subscribers about changes and returns the same snapshot until something changes", () => {
    const cb = vi.fn();
    const off = subscribeSettings(cb);
    const before = getSettings();
    expect(getSettings()).toBe(before);
    setDigitKeys(false);
    expect(cb).toHaveBeenCalledTimes(1);
    expect(getSettings()).not.toBe(before);
    off();
    setDigitKeys(true);
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("still works when storage is blocked", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    setTheme("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(getSettings().theme).toBe("dark");
    spy.mockRestore();
  });
});

describe("buzz when they speak", () => {
  const original = Object.getOwnPropertyDescriptor(Navigator.prototype, "vibrate");
  afterEach(() => {
    if (original) Object.defineProperty(Navigator.prototype, "vibrate", original);
    else delete (navigator as unknown as { vibrate?: unknown }).vibrate;
  });

  it("is off until chosen, and the choice is kept", () => {
    expect(getSettings().buzz).toBe(false);
    setBuzz(true);
    expect(getSettings().buzz).toBe(true);
    expect(localStorage.getItem("onbeat:buzz")).toBe("on");
    forgetSettings();
    expect(getSettings().buzz).toBe(true);
    setBuzz(false);
    expect(localStorage.getItem("onbeat:buzz")).toBeNull();
  });

  it("vibrates 200, 100, 200 where the browser can", () => {
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
    expect(buzzNow()).toBe(true);
    expect(vibrate).toHaveBeenCalledExactlyOnceWith([200, 100, 200]);
  });

  it("does nothing, without an error, where it cannot", () => {
    Object.defineProperty(navigator, "vibrate", { value: undefined, configurable: true });
    expect(buzzNow()).toBe(false);
    Object.defineProperty(navigator, "vibrate", {
      value: () => {
        throw new Error("blocked");
      },
      configurable: true,
    });
    expect(buzzNow()).toBe(false);
  });
});

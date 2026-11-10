import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adaptation } from "@/harness/ability/capacity";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { speakEmergency, stopEmergency } from "@/harness/emergency/speak";
import { browserBasicSpeech } from "@/lib/voice/browser";
import { forgetSettings, setDwellMs, setScanMode } from "@/lib/settings";
import { clearSoundFailure, reportSoundFailure, soundFailed, SOUND_FAILED_TEXT, SOUND_LOCKED_TEXT, SPEECH_START_MS } from "./sound-state";
import { ScanProvider } from "./use-scanning";

function app(over: Partial<ReturnType<typeof adaptation>>) {
  const value = { profile: DEFAULT_ABILITY, mode: "minimal" as const, adaptation: { ...adaptation("minimal", DEFAULT_ABILITY), confirmAmbiguous: false, ...over } };
  return render(
    <CapacityProvider value={value}>
      <ScanProvider>
        <p>page</p>
      </ScanProvider>
    </CapacityProvider>,
  );
}

class Utterance {
  lang = "";
  voice: unknown = null;
  rate = 1;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  constructor(public text: string) {}
}
const voice = (name: string, lang: string, localService: boolean) => ({ name, lang, localService, default: false, voiceURI: name });

let spoken: Utterance[];
let synth: { speak: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn>; getVoices: ReturnType<typeof vi.fn>; speaking: boolean; pending: boolean };
function install(voices: ReturnType<typeof voice>[] = []) {
  spoken = [];
  synth = { speak: vi.fn((u: Utterance) => spoken.push(u)), cancel: vi.fn(), getVoices: vi.fn(() => voices), speaking: false, pending: false };
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  vi.stubGlobal("speechSynthesis", synth);
}

beforeEach(() => {
  localStorage.clear();
  forgetSettings();
  clearSoundFailure();
  install();
});
afterEach(() => {
  stopEmergency();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  clearSoundFailure();
  forgetSettings();
});

describe("dwell needs the sound turned on once", () => {
  const activation = (hasBeenActive: boolean) => vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { userActivation: { hasBeenActive, isActive: false } }));

  it("says so until a key or a tap", () => {
    activation(false);
    app({ dwell: true });
    expect(screen.getByRole("status")).toHaveTextContent(SOUND_LOCKED_TEXT);
    fireEvent.keyDown(document.body, { key: "a" });
    expect(screen.queryByText(SOUND_LOCKED_TEXT)).toBeNull();
  });

  it("is not shown when the page has been used, or when dwell is off", () => {
    activation(true);
    app({ dwell: true });
    expect(screen.queryByText(SOUND_LOCKED_TEXT)).toBeNull();
    cleanup();
    activation(false);
    app({ dwell: false });
    expect(screen.queryByText(SOUND_LOCKED_TEXT)).toBeNull();
  });

  it("can be dismissed by dwelling, with no key", () => {
    vi.useFakeTimers();
    setDwellMs(500);
    activation(false);
    app({ dwell: true });
    const dismiss = screen.getByRole("button", { name: "Dismiss" });
    fireEvent.pointerOver(dismiss);
    act(() => void vi.advanceTimersByTime(500));
    expect(screen.queryByText(SOUND_LOCKED_TEXT)).toBeNull();
  });

  it("can be dismissed by a switch", () => {
    setScanMode("step");
    activation(false);
    app({ dwell: true, scanning: true });

    fireEvent.keyDown(document.body, { key: "Enter", code: "Enter" });
    expect(screen.queryByText(SOUND_LOCKED_TEXT)).toBeNull();
  });
});

describe("the device voice", () => {
  const speak = () => browserBasicSpeech("en-CA").speak("Hello.", 1);

  it("resolves when it plays, and clears an earlier failure", async () => {
    reportSoundFailure();
    const done = speak();
    spoken[0].onstart?.();
    spoken[0].onend?.();
    await expect(done).resolves.toBeUndefined();
    expect(soundFailed()).toBe(false);
  });

  it("an error rejects, so the line is not counted as said, and the screen says so", async () => {
    const done = speak();
    spoken[0].onerror?.({ error: "synthesis-failed" });
    await expect(done).rejects.toThrow();
    expect(soundFailed()).toBe(true);
  });

  it("stopped is not a failure", async () => {
    const done = speak();
    spoken[0].onerror?.({ error: "interrupted" });
    await expect(done).resolves.toBeUndefined();
    expect(soundFailed()).toBe(false);
  });

  it("nothing started within 2 s is a failure", async () => {
    vi.useFakeTimers();
    const done = speak();
    const caught = expect(done).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(SPEECH_START_MS + 10);
    await caught;
    expect(soundFailed()).toBe(true);
  });

  it("started, then long, is not a failure", async () => {
    vi.useFakeTimers();
    const done = speak();
    spoken[0].onstart?.();
    await vi.advanceTimersByTimeAsync(SPEECH_START_MS * 3);
    spoken[0].onend?.();
    await expect(done).resolves.toBeUndefined();
    expect(soundFailed()).toBe(false);
  });

  it("no speech at all is a failure too", async () => {
    vi.stubGlobal("speechSynthesis", undefined);
    await expect(speak()).rejects.toThrow();
    expect(soundFailed()).toBe(true);
  });

  it("chooses a voice that runs on the device", () => {
    install([voice("Cloud", "en-CA", false), voice("Local", "en-CA", true)]);
    void speak().catch(() => {});
    expect((spoken[0].voice as { name: string }).name).toBe("Local");
  });

  it("waits about 60 ms after a cancel before it speaks", async () => {
    vi.useFakeTimers();
    const basic = browserBasicSpeech("en-CA");
    basic.stop();
    const done = basic.speak("Hello.", 1);
    expect(spoken).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(70);
    expect(spoken).toHaveLength(1);
    spoken[0].onend?.();
    await done;
  });

  it("stop during the wait speaks nothing and settles", async () => {
    vi.useFakeTimers();
    const basic = browserBasicSpeech("en-CA");
    basic.stop();
    const done = basic.speak("Hello.", 1);
    basic.stop();
    await expect(done).resolves.toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    expect(spoken).toHaveLength(0);
  });
});

describe("Emergency reports a failure the same way", () => {
  beforeEach(() => vi.useFakeTimers());

  it("an error is tried again with the default voice, and a second error says so", () => {
    speakEmergency("Help.", "en-CA");
    spoken[0].onerror?.({ error: "synthesis-failed" });
    expect(spoken).toHaveLength(2);
    expect(soundFailed()).toBe(false);
    spoken[1].onerror?.({ error: "synthesis-failed" });
    expect(soundFailed()).toBe(true);
  });

  it("nothing started within 2 s: tried once more, then says so", () => {
    speakEmergency("Help.", "en-CA");
    act(() => void vi.advanceTimersByTime(SPEECH_START_MS + 1));
    act(() => void vi.advanceTimersByTime(100));
    expect(spoken).toHaveLength(2);
    expect(soundFailed()).toBe(false);
    act(() => void vi.advanceTimersByTime(SPEECH_START_MS + 1));
    expect(soundFailed()).toBe(true);
  });

  it("a message that started is fine, and stopping it is not a failure", () => {
    speakEmergency("Help.", "en-CA");
    spoken[0].onstart?.();
    act(() => void vi.advanceTimersByTime(SPEECH_START_MS * 3));
    expect(soundFailed()).toBe(false);
    speakEmergency("Help.", "en-CA");
    stopEmergency();
    act(() => void vi.advanceTimersByTime(SPEECH_START_MS * 3));
    expect(soundFailed()).toBe(false);
  });
});

describe("the failure notice", () => {
  it("shows on screen and goes with Dismiss", () => {
    app({});
    act(() => reportSoundFailure());
    expect(screen.getByRole("status")).toHaveTextContent(SOUND_FAILED_TEXT);
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(SOUND_FAILED_TEXT)).toBeNull();
  });
});

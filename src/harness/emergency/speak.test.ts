import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { speakEmergency, stopEmergency } from "./speak";

class Utterance {
  lang = "";
  voice: unknown = null;
  onend: (() => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  constructor(public text: string) {}
}

const voice = (name: string, lang: string, localService: boolean) => ({ name, lang, localService, default: false, voiceURI: name });

let spoken: Utterance[];
let cancel: ReturnType<typeof vi.fn>;
let synth: { speak: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn>; getVoices: ReturnType<typeof vi.fn>; speaking: boolean; pending: boolean };

function install(voices: ReturnType<typeof voice>[], busy = false) {
  spoken = [];
  cancel = vi.fn();
  synth = { speak: vi.fn((u: Utterance) => spoken.push(u)), cancel, getVoices: vi.fn(() => voices), speaking: busy, pending: false };
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  vi.stubGlobal("speechSynthesis", synth);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  stopEmergency();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("speakEmergency: the voice", () => {
  it("uses a voice that runs on the device for the language, never a cloud one", () => {
    install([voice("Cloud GB", "en-GB", false), voice("Local US", "en-US", true), voice("Local GB", "en-GB", true)]);
    expect(speakEmergency("Help.", "en-GB")).toBe(true);
    expect((spoken[0].voice as { name: string }).name).toBe("Local GB");
    expect(spoken[0].lang).toBe("en-GB");
    expect(spoken[0].text).toBe("Help.");
  });

  it("falls back to a local voice for the same language, then any local voice, then the default", () => {
    install([voice("Cloud CA", "en-CA", false), voice("Local US", "en-US", true), voice("Local FR", "fr-FR", true)]);
    speakEmergency("Help.", "en-CA");
    expect((spoken[0].voice as { name: string }).name).toBe("Local US");
    speakEmergency("Help.", "de-DE");
    expect((spoken[1].voice as { name: string }).name).toBe("Local US");

    install([voice("Cloud CA", "en-CA", false)]);
    speakEmergency("Help.", "en-CA");
    expect(spoken[0].voice).toBeNull();
    expect(spoken[0].lang).toBe("en-CA");
  });

  it("reads the language with an underscore or any case", () => {
    install([voice("Local GB", "en_GB", true), voice("Local AU", "en-AU", true)]);
    speakEmergency("Help.", "EN-gb");
    expect((spoken[0].voice as { name: string }).name).toBe("Local GB");
  });

  it("copes with a device that cannot list voices", () => {
    install([]);
    synth.getVoices = vi.fn(() => {
      throw new Error("no voices");
    });
    expect(speakEmergency("Help.", "en-CA")).toBe(true);
    expect(spoken[0].voice).toBeNull();
  });

  it("says no when there is no speech at all", () => {
    vi.stubGlobal("speechSynthesis", undefined);
    expect(speakEmergency("Help.", "en-CA")).toBe(false);
  });
});

describe("speakEmergency: when the voice fails", () => {
  it("tries once more with no language and no chosen voice", () => {
    install([voice("Local GB", "en-GB", true)]);
    const onEnd = vi.fn();
    speakEmergency("Help.", "en-GB", onEnd);
    spoken[0].onerror?.({ error: "synthesis-failed" });
    expect(spoken).toHaveLength(2);
    expect(spoken[1].voice).toBeNull();
    expect(spoken[1].lang).toBe("");
    expect(onEnd).not.toHaveBeenCalled();
    // A second failure is the end of it: no third try.
    spoken[1].onerror?.({ error: "synthesis-failed" });
    expect(spoken).toHaveLength(2);
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it("does not try again when the person stopped it, or something else took over", () => {
    install([voice("Local GB", "en-GB", true)]);
    for (const error of ["interrupted", "canceled"]) {
      speakEmergency("Help.", "en-GB");
      spoken.at(-1)!.onerror?.({ error });
    }
    expect(spoken).toHaveLength(2);
  });

  it("reports the end of the message", () => {
    install([]);
    const onEnd = vi.fn();
    speakEmergency("Help.", "en-GB", onEnd);
    spoken[0].onend?.();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});

describe("speakEmergency: starting while the device is already speaking", () => {
  it("cancels, then starts a moment later, so the browser does not drop the new message", () => {
    install([], true);
    speakEmergency("Help.", "en-GB");
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(spoken).toHaveLength(0);
    vi.advanceTimersByTime(100);
    expect(spoken).toHaveLength(1);
  });

  it("starts at once, without a cancel, when nothing was speaking", () => {
    install([], false);
    speakEmergency("Help.", "en-GB");
    expect(cancel).not.toHaveBeenCalled();
    expect(spoken).toHaveLength(1);
  });

  it("a message asked for twice quickly is said once", () => {
    install([], true);
    speakEmergency("Help.", "en-GB");
    speakEmergency("Help.", "en-GB");
    vi.advanceTimersByTime(200);
    expect(spoken).toHaveLength(1);
  });

  it("stop cancels a start that is waiting", () => {
    install([], true);
    speakEmergency("Help.", "en-GB");
    stopEmergency();
    vi.advanceTimersByTime(200);
    expect(spoken).toHaveLength(0);
  });
});

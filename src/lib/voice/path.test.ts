import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkerLike } from "@/lib/worker-like";
import { VoiceEngine, type AudioOut, type BasicSpeech } from "./engine";
import type { VoiceWorkerRequest } from "./messages";
import { SpeakError, VoiceRouter, type RouterDeps } from "./router";

/** Kokoro while it downloads: it takes every message and never answers. */
class LoadingKokoro implements WorkerLike {
  sent: VoiceWorkerRequest[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  postMessage(m: unknown) {
    this.sent.push(m as VoiceWorkerRequest);
  }
  terminate() {}
}

function engineOver(speak: RouterDeps["speak"], kokoro: WorkerLike | null) {
  const router = new VoiceRouter({ kokoro, speak, warm: async () => true });
  const spoken: string[] = [];
  const basic: BasicSpeech = { speak: vi.fn(async (t: string) => void spoken.push(t)), stop: vi.fn() };
  const audio: AudioOut = { play: vi.fn(async () => {}), stop: vi.fn() };
  const engine = new VoiceEngine({ worker: router, audio, basic, voice: () => "f_us_bright", speed: () => 1, parallel: 3 });
  return { engine, spoken };
}

describe("the voice path: the voice server, Kokoro and the device voice", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("falls back at once on HTTP 503, without waiting out the 2 s", async () => {
    const kokoro = new LoadingKokoro();
    const { engine, spoken } = engineOver(async () => { throw new SpeakError(503); }, kokoro);
    const fellBack: string[] = [];
    engine.on("fallback", (t) => fellBack.push(t));
    engine.load();
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.mode).toBe("natural");
    void engine.speak("Hello there");
    await vi.advanceTimersByTimeAsync(50);
    expect(spoken).toEqual(["Hello there"]);
    expect(fellBack).toEqual(["Hello there"]);
    // Kokoro was asked to load because of the failure, and was not asked to make the line.
    expect(kokoro.sent).toEqual([{ type: "load" }]);
  });

  it("falls back at once on a network error, a missing session (401), a rate limit (429) and a paused voice (503)", async () => {
    // Only a real outage (a network error or a 5xx) starts Kokoro's download; a refusal is about the request.
    const outage = [new TypeError("Failed to fetch"), new SpeakError(503)];
    const refused = [new SpeakError(401), new SpeakError(429)];
    for (const failure of [...outage, ...refused]) {
      const kokoro = new LoadingKokoro();
      const { engine, spoken } = engineOver(async () => { throw failure; }, kokoro);
      engine.load();
      await vi.advanceTimersByTimeAsync(0);
      void engine.speak("Hello there");
      await vi.advanceTimersByTimeAsync(50);
      expect(spoken).toEqual(["Hello there"]);
      expect(kokoro.sent).toEqual(outage.includes(failure) ? [{ type: "load" }] : []);
    }
  });
});

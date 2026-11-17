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

/** Kokoro that is up and makes every line. */
class WorkingKokoro implements WorkerLike {
  sent: VoiceWorkerRequest[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  postMessage(m: unknown) {
    const msg = m as VoiceWorkerRequest;
    this.sent.push(msg);
    if (msg.type === "load") queueMicrotask(() => this.onmessage?.({ data: { type: "ready" } } as MessageEvent));
    if (msg.type === "generate") queueMicrotask(() => this.onmessage?.({ data: { type: "audio", id: msg.id, samples: new Float32Array(2), sampleRate: 24000 } } as MessageEvent));
  }
  terminate() {}
}

describe("the person's choice of voice engine", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setUp(kokoro: WorkerLike) {
    const speak = vi.fn<RouterDeps["speak"]>(async () => { throw new SpeakError(503, "unconfigured"); });
    const warm = vi.fn(async () => { throw new SpeakError(503, "unconfigured"); });
    const router = new VoiceRouter({ kokoro, speak, warm });
    const spoken: string[] = [];
    const basic: BasicSpeech = { speak: vi.fn(async (t: string) => void spoken.push(t)), stop: vi.fn() };
    const audio: AudioOut = { play: vi.fn(async () => {}), stop: vi.fn() };
    const engine = new VoiceEngine({ worker: router, audio, basic, voice: () => "f_us_bright", speed: () => 1, parallel: 3 });
    return { engine, spoken, speak, warm, audio };
  }

  it("with no voice server, the backup voice starts loading at open, so the first line is not made to wait; picking the on-device AI voice keeps it", async () => {
    const kokoro = new WorkingKokoro();
    const t = setUp(kokoro);
    t.engine.load();
    await vi.advanceTimersByTimeAsync(0);
    // The wake call was refused: Kokoro loads now, once, before any line is asked for.
    expect(kokoro.sent).toEqual([{ type: "load" }]);
    t.engine.setEngine("on-device-ai");
    await vi.advanceTimersByTimeAsync(0);
    expect(kokoro.sent.filter((m) => m.type === "load")).toHaveLength(1);
    expect(t.engine.mode).toBe("natural");
    void t.engine.speak("Hello there");
    await vi.advanceTimersByTimeAsync(50);
    expect(t.audio.play).toHaveBeenCalledTimes(1);
    expect(t.spoken).toEqual([]);
    expect(kokoro.sent.filter((m) => m.type === "generate")).toHaveLength(1);
  });

  it("with the device voice chosen, nothing is downloaded and the device voice speaks", async () => {
    const kokoro = new WorkingKokoro();
    const t = setUp(kokoro);
    t.engine.setEngine("device");
    t.engine.load();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.engine.mode).toBe("basic");
    void t.engine.speak("Hello there");
    await vi.advanceTimersByTimeAsync(50);
    expect(t.spoken).toEqual(["Hello there"]);
    expect(t.warm).not.toHaveBeenCalled();
    expect(t.speak).not.toHaveBeenCalled();
    expect(kokoro.sent).toEqual([]);
  });

  it("a refused wake call loads Kokoro at open, and the first line is then made by it, not the device voice", async () => {
    const kokoro = new WorkingKokoro();
    const t = setUp(kokoro);
    t.engine.load();
    await vi.advanceTimersByTimeAsync(0);
    expect(kokoro.sent).toEqual([{ type: "load" }]);
    void t.engine.speak("Hello there");
    await vi.advanceTimersByTimeAsync(50);
    expect(t.audio.play).toHaveBeenCalledTimes(1);
    expect(t.spoken).toEqual([]);
  });

  it("a server that was down at open, then the device voice chosen: no Kokoro and no more server requests", async () => {
    const kokoro = new WorkingKokoro();
    let answerWarm: (v: boolean) => void = () => {};
    const warm = vi.fn(() => new Promise<boolean>((resolve) => (answerWarm = resolve)));
    const speak = vi.fn<RouterDeps["speak"]>(async () => { throw new SpeakError(503); });
    const router = new VoiceRouter({ kokoro, speak, warm });
    const spoken: string[] = [];
    const basic: BasicSpeech = { speak: vi.fn(async (t: string) => void spoken.push(t)), stop: vi.fn() };
    const engine = new VoiceEngine({ worker: router, audio: { play: vi.fn(async () => {}), stop: vi.fn() }, basic, voice: () => "f_us_bright", speed: () => 1, parallel: 3 });
    // The app opened before the profile's choice was known: the server is being asked.
    engine.load();
    expect(warm).toHaveBeenCalledTimes(1);
    engine.setEngine("device");
    // Its answer is a real outage, but the person no longer uses it.
    answerWarm(false);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(kokoro.sent).toEqual([]);
    expect(warm).toHaveBeenCalledTimes(1);
    void engine.speak("Hello there");
    await vi.advanceTimersByTimeAsync(50);
    expect(spoken).toEqual(["Hello there"]);
    expect(speak).not.toHaveBeenCalled();
    expect(engine.mode).toBe("basic");
  });

  it("a line still in flight to the server when the device voice is chosen can't download Kokoro either", async () => {
    const kokoro = new WorkingKokoro();
    let fail: (e: unknown) => void = () => {};
    const speak = vi.fn<RouterDeps["speak"]>(() => new Promise((_, reject) => (fail = reject)));
    const router = new VoiceRouter({ kokoro, speak, warm: async () => true });
    const engine = new VoiceEngine({ worker: router, audio: { play: vi.fn(async () => {}), stop: vi.fn() }, basic: { speak: vi.fn(async () => {}), stop: vi.fn() }, voice: () => "f_us_bright", speed: () => 1, parallel: 3 });
    engine.load();
    await vi.advanceTimersByTimeAsync(0);
    engine.prepareReply("Hello there");
    await vi.advanceTimersByTimeAsync(0);
    engine.setEngine("device");
    fail(new TypeError("Failed to fetch"));
    await vi.advanceTimersByTimeAsync(0);
    expect(kokoro.sent).toEqual([]);
  });

  it("goes back to the voice server when it is picked again", async () => {
    const kokoro = new WorkingKokoro();
    const t = setUp(kokoro);
    t.engine.load();
    await vi.advanceTimersByTimeAsync(0);
    t.engine.setEngine("device");
    expect(t.engine.mode).toBe("basic");
    t.engine.setEngine("server");
    await vi.advanceTimersByTimeAsync(0);
    // The server voice is asked again, and it is still not set up: the backup voice, already loaded, speaks.
    expect(t.warm).toHaveBeenCalledTimes(2);
    expect(t.engine.mode).toBe("natural");
  });
});

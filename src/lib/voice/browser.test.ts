import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkerLike } from "@/lib/worker-like";
import { resetStandIn, standInKnown } from "./stand-in";
import { lazyWorker, resetWarmRefusal, unlockAudioOnFirstGesture, warmServer } from "./browser";

afterEach(() => {
  vi.unstubAllGlobals();
  resetWarmRefusal();
});

describe("warmServer", () => {
  it("stops calling /api/speak?warm=1 after the first 503 that says the voice is not set up", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: "unconfigured" }), { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(warmServer()).rejects.toMatchObject({ status: 503 });
    await expect(warmServer()).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("treats a 200 that says the voice is not set up as the same refusal, and stops asking", async () => {
    const fetchMock = vi.fn(async () => Response.json({ status: "unconfigured" }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(warmServer()).rejects.toMatchObject({ status: 503, reason: "unconfigured" });
    await expect(warmServer()).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives up after 60 s, so a stalled wake call counts as failed", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal?.reason))),
      ),
    );
    const ctrl = new AbortController();
    timeout.mockReturnValue(ctrl.signal);
    const result = warmServer();
    expect(timeout).toHaveBeenCalledWith(60_000);
    ctrl.abort();
    expect(await result).toBe(false);
    timeout.mockRestore();
  });

  it("learns from the wake call whether ElevenLabs speaks OnBeat voices, without another request", async () => {
    resetStandIn();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204, headers: { "x-onbeat-stand-in": "1" } })));
    expect(await warmServer()).toBe(true);
    expect(standInKnown()).toBe(true);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    expect(await warmServer()).toBe(true);
    expect(standInKnown()).toBe(false);
    resetStandIn();
  });

  it("is true when the server answers that it's ready", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    expect(await warmServer()).toBe(true);
  });

  it("is false for an outage (a 5xx or no network), but rejects with the status when the answer is about the request", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 503 })));
    expect(await warmServer()).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    expect(await warmServer()).toBe(false);
    for (const status of [401, 429]) {
      vi.stubGlobal("fetch", vi.fn(async () => new Response('{"error":"session"}', { status })));
      await expect(warmServer()).rejects.toMatchObject({ status });
    }
  });

  it("rejects when the voice is paused or not set up (a 503 that says so), but a plain 503 is an outage", async () => {
    for (const error of ["paused", "unconfigured"]) {
      resetWarmRefusal();
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error }), { status: 503 })));
      await expect(warmServer()).rejects.toMatchObject({ status: 503, reason: error });
    }
    resetWarmRefusal();
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"error":"unavailable"}', { status: 503 })));
    expect(await warmServer()).toBe(false);
  });

  it("re-mints a lost session once and wakes the server, so a warm 401 is not an outage", async () => {
    const urls: string[] = [];
    let warmed = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(url);
        if (url === "/") return new Response("<html>", { status: 200 });
        return warmed++ === 0 ? new Response('{"error":"session"}', { status: 401 }) : new Response(null, { status: 204 });
      }),
    );
    expect(await warmServer()).toBe(true);
    expect(urls).toEqual(["/api/speak?warm=1", "/", "/api/speak?warm=1"]);
  });
});

/** A 16-bit mono WAV of `n` samples. */
function wav(n = 4): ArrayBuffer {
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const text = (at: number, s: string) => [...s].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)));
  text(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); text(8, "WAVE"); text(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 24000, true);
  v.setUint32(28, 48000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, "data"); v.setUint32(40, n * 2, true);
  return buf;
}

describe("speakViaServer", () => {
  const req = { text: "Hello there", voice: "f_us_bright", speed: 1 };
  /** The formats asked for, in order, over the calls made so far. */
  const asked = (fetchMock: ReturnType<typeof vi.fn>) =>
    fetchMock.mock.calls.map((c) => (JSON.parse((c[1] as RequestInit).body as string) as { format: string }).format);

  async function fresh(canPlayType: string) {
    vi.resetModules();
    vi.stubGlobal("Audio", class { canPlayType = vi.fn(() => canPlayType); });
    return (await import("./browser")).speakViaServer;
  }

  it("requests opus when canPlayType says so, mp3 otherwise; plays a WAV response either way", async () => {
    for (const [canPlay, format] of [["probably", "opus"], ["maybe", "opus"], ["", "mp3"]]) {
      const speakViaServer = await fresh(canPlay);
      const fetchMock = vi.fn(async () => new Response(wav(6), { status: 200, headers: { "content-type": "audio/wav" } }));
      vi.stubGlobal("fetch", fetchMock);
      const clip = await speakViaServer(req, new AbortController().signal);
      expect(asked(fetchMock)).toEqual([format]);
      expect(clip).toMatchObject({ sampleRate: 24000 });
      expect((clip as { samples: Float32Array }).samples).toHaveLength(6);
      const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe("/api/speak");
      expect(JSON.parse(init.body as string)).toEqual({ ...req, format });
    }
  });

  it("sends the OnBeat voice as the fallback for an ElevenLabs voice, and only then", async () => {
    vi.resetModules();
    vi.stubGlobal("Audio", class { canPlayType = vi.fn(() => "probably"); });
    const browser = await import("./browser");
    browser.setCurrentVoice({ gender: "male", accent: "british", style: "calm", speed: "normal", v: 2, custom: { provider: "elevenlabs", voiceId: "21m00Tcm4TlvDq8ikWAM" } });
    const fetchMock = vi.fn(async () => new Response(wav(2), { status: 200, headers: { "content-type": "audio/wav" } }));
    vi.stubGlobal("fetch", fetchMock);
    await browser.speakViaServer({ text: "Hi", voice: "eleven:21m00Tcm4TlvDq8ikWAM", speed: 1 }, new AbortController().signal);
    await browser.speakViaServer(req, new AbortController().signal);
    const bodies = fetchMock.mock.calls.map((c) => JSON.parse((c as unknown as [string, RequestInit])[1].body as string) as Record<string, unknown>);
    expect(bodies[0].fallback).toBe("m_gb_calm");
    expect("fallback" in bodies[1]).toBe(false);
  });

  it("asked a server for formats before the format option, which answers WAV, still plays it", async () => {
    const speakViaServer = await fresh("probably");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(wav(3), { status: 200 })));
    expect(((await speakViaServer(req, new AbortController().signal)) as { samples: Float32Array }).samples).toHaveLength(3);
  });

  it("throws SpeakError with the status for an HTTP error", async () => {
    const speakViaServer = await fresh("probably");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    await expect(speakViaServer(req, new AbortController().signal)).rejects.toMatchObject({ status: 401 });
  });

  it("keeps the reason a line was refused for", async () => {
    const speakViaServer = await fresh("probably");
    for (const [status, error] of [[503, "paused"], [503, "unconfigured"], [429, "daily_cap"]] as const) {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error }), { status })));
      await expect(speakViaServer(req, new AbortController().signal)).rejects.toMatchObject({ status, reason: error });
    }
  });

  it("re-mints a lost session once and asks for the line again", async () => {
    const speakViaServer = await fresh("probably");
    let n = 0;
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/") return new Response("<html>", { status: 200 });
      return n++ === 0 ? new Response('{"error":"session"}', { status: 401 }) : new Response(wav(3), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(((await speakViaServer(req, new AbortController().signal)) as { samples: Float32Array }).samples).toHaveLength(3);
    expect(fetchMock.mock.calls.map(([u]) => u)).toEqual(["/api/speak", "/", "/api/speak"]);
  });

  it("asks for the next format down when the browser can't decode what came back, and keeps asking for that", async () => {
    const speakViaServer = await fresh("probably");
    class Decoder {
      async decodeAudioData(): Promise<never> {
        throw new DOMException("Unable to decode audio data", "EncodingError");
      }
    }
    vi.stubGlobal("OfflineAudioContext", Decoder);
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const { format } = JSON.parse(init.body as string) as { format: string };
      return format === "wav"
        ? new Response(wav(5), { status: 200, headers: { "content-type": "audio/wav" } })
        : new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": format === "opus" ? "audio/ogg" : "audio/mpeg" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const clip = (await speakViaServer(req, new AbortController().signal)) as { samples: Float32Array };
    expect(clip.samples).toHaveLength(5);
    expect(asked(fetchMock)).toEqual(["opus", "mp3", "wav"]);
    await speakViaServer(req, new AbortController().signal);
    expect(asked(fetchMock)).toEqual(["opus", "mp3", "wav", "wav"]);
  });

  it("plays an ElevenLabs line the route answers as MP3 though Opus was asked for, with no second request", async () => {
    const speakViaServer = await fresh("probably");
    vi.stubGlobal("OfflineAudioContext", class {
      async decodeAudioData() {
        return { length: 4, numberOfChannels: 1, sampleRate: 44100, getChannelData: () => new Float32Array(4) };
      }
    });
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([73, 68, 51]), { status: 200, headers: { "content-type": "audio/mpeg" } }));
    vi.stubGlobal("fetch", fetchMock);
    const clip = await speakViaServer({ text: "Hi", voice: "eleven:21m00Tcm4TlvDq8ikWAM", speed: 1 }, new AbortController().signal);
    expect(clip).toMatchObject({ sampleRate: 44100 });
    expect(asked(fetchMock)).toEqual(["opus"]);
  });

    it("doesn't try again once the line has been given up on", async () => {
    const speakViaServer = await fresh("probably");
    vi.stubGlobal("OfflineAudioContext", class { async decodeAudioData(): Promise<never> { throw new Error("no"); } });
    const ctrl = new AbortController();
    const fetchMock = vi.fn(async () => {
      ctrl.abort();
      return new Response(new Uint8Array([1]), { status: 200, headers: { "content-type": "audio/ogg" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(speakViaServer(req, ctrl.signal)).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("unlockAudioOnFirstGesture", () => {
  /**
   * `refusals`: how many resume() calls stay pending, as WebKit's do when they aren't made inside a
   * gesture it counts as unlocking; the next one after those puts the context in the running state.
   */
  function fakeContext(refusals = 0) {
    const source = { buffer: null as unknown, connect: vi.fn(), start: vi.fn() };
    const ctx = {
      state: "suspended" as "suspended" | "running",
      source,
      destination: {},
      resume: vi.fn((): Promise<void> => {
        if (ctx.resume.mock.calls.length <= refusals) return new Promise<void>(() => {});
        ctx.state = "running";
        return Promise.resolve();
      }),
      createBuffer: vi.fn(() => ({ silent: true })),
      createBufferSource: vi.fn(() => source),
    };
    return ctx;
  }
  const stopListening: (() => void)[] = [];
  afterEach(() => stopListening.splice(0).forEach((off) => off()));
  const install = (ctx: ReturnType<typeof fakeContext> | null) => {
    const off = unlockAudioOnFirstGesture(() => ctx as unknown as AudioContext | null);
    stopListening.push(off);
    return off;
  };
  const GESTURES = ["pointerdown", "pointerup", "click", "touchend", "keydown"];
  const fire = (type: string, on: EventTarget = document.body) => on.dispatchEvent(new Event(type, { bubbles: true }));
  /** Lets the promise resume() returned settle. */
  const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

  it("first pointerdown resumes the context and plays a silent buffer once", async () => {
    const ctx = fakeContext();
    install(ctx);
    // On something inside the page: the listener is on the document, in the capture phase, so a handler that stops the event doesn't hide it.
    const button = document.body.appendChild(document.createElement("button"));
    button.addEventListener("pointerdown", (e) => e.stopPropagation());
    fire("pointerdown", button);
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(ctx.createBuffer).toHaveBeenCalledWith(1, 1, 22050);
    expect(ctx.source.buffer).toEqual({ silent: true });
    expect(ctx.source.connect).toHaveBeenCalledWith(ctx.destination);
    expect(ctx.source.start).toHaveBeenCalledWith(0);
    expect(ctx.source.start).toHaveBeenCalledTimes(1);
    // The context is running now, so nothing more happens, from any of the gestures.
    await settled();
    for (const type of GESTURES) fire(type, button);
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(ctx.source.start).toHaveBeenCalledTimes(1);
    button.remove();
  });

  it("keeps listening until the context is running", async () => {
    // WebKit leaves a resume() that a touch's pointerdown made pending; the click that follows is the gesture it counts.
    const ctx = fakeContext(1);
    install(ctx);
    fire("pointerdown");
    await settled();
    expect(ctx.state).toBe("suspended");
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(ctx.source.start).toHaveBeenCalledTimes(1);
    // Still listening: the next gesture tries again, and this time it takes.
    fire("click");
    await settled();
    expect(ctx.state).toBe("running");
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    expect(ctx.source.start).toHaveBeenCalledTimes(2);
    // And now the listeners are gone.
    for (const type of GESTURES) fire(type);
    await settled();
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    expect(ctx.source.start).toHaveBeenCalledTimes(2);
  });

  it("a click alone unlocks", async () => {
    const ctx = fakeContext();
    install(ctx);
    fire("click");
    await settled();
    expect(ctx.state).toBe("running");
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(ctx.source.start).toHaveBeenCalledTimes(1);
    for (const type of GESTURES) fire(type);
    expect(ctx.resume).toHaveBeenCalledTimes(1);
  });

  it("any one of pointerdown, pointerup, click, touchend and keydown unlocks it, once", async () => {
    for (const type of GESTURES) {
      const ctx = fakeContext();
      const off = install(ctx);
      fire(type);
      await settled();
      expect(ctx.state, type).toBe("running");
      expect(ctx.resume, type).toHaveBeenCalledTimes(1);
      for (const again of GESTURES) fire(again);
      expect(ctx.resume, type).toHaveBeenCalledTimes(1);
      off();
    }
  });

  it("does nothing before the first gesture, and stops listening when the browser has no audio context", () => {
    const ctx = fakeContext();
    install(ctx);
    expect(ctx.resume).not.toHaveBeenCalled();
    const off = install(null);
    expect(() => fire("pointerdown")).not.toThrow();
    off();
  });

  it("doesn't throw when the context refuses, and tries again on the next gesture", async () => {
    const ctx = fakeContext();
    ctx.resume.mockRejectedValue(new Error("not allowed"));
    ctx.createBufferSource.mockImplementation(() => {
      throw new Error("closed");
    });
    install(ctx);
    expect(() => fire("keydown")).not.toThrow();
    await settled();
    expect(() => fire("click")).not.toThrow();
    expect(ctx.resume).toHaveBeenCalledTimes(2);
  });
});

describe("lazyWorker", () => {
  it("makes the worker on the first message, not before, and passes its answers on", () => {
    const made: { sent: unknown[]; onmessage: ((e: MessageEvent) => void) | null }[] = [];
    const lazy = lazyWorker(() => {
      const w = { sent: [] as unknown[], onmessage: null as ((e: MessageEvent) => void) | null, postMessage: (m: unknown) => void w.sent.push(m), terminate: vi.fn() };
      made.push(w);
      return w as WorkerLike & { sent: unknown[] };
    });
    const heard: unknown[] = [];
    lazy.onmessage = (e) => heard.push(e.data);
    expect(made).toHaveLength(0);
    lazy.postMessage({ type: "load" });
    lazy.postMessage({ type: "generate" });
    expect(made).toHaveLength(1);
    expect(made[0].sent).toEqual([{ type: "load" }, { type: "generate" }]);
    made[0].onmessage?.({ data: "hi" } as MessageEvent);
    expect(heard).toEqual(["hi"]);
  });

  it("passes on a failure to load or run the worker, so Kokoro can be marked failed", () => {
    const made: { onmessage: ((e: MessageEvent) => void) | null; onerror?: ((e: ErrorEvent) => void) | null }[] = [];
    const lazy = lazyWorker(() => {
      const w = { onmessage: null, onerror: null, postMessage: () => {}, terminate: vi.fn() };
      made.push(w);
      return w as WorkerLike;
    });
    const failures: string[] = [];
    lazy.onerror = (e) => failures.push(e.message);
    lazy.postMessage({ type: "load" });
    made[0].onerror?.({ message: "script failed to load" } as ErrorEvent);
    expect(failures).toEqual(["script failed to load"]);
  });

  it("terminating a worker that was never made makes nothing", () => {
    const make = vi.fn();
    lazyWorker(make).terminate();
    expect(make).not.toHaveBeenCalled();
  });
});

describe("the browser voice and Kokoro", () => {
  class FakeWorker implements WorkerLike {
    static made: FakeWorker[] = [];
    sent: unknown[] = [];
    onmessage: ((e: MessageEvent) => void) | null = null;
    constructor() {
      FakeWorker.made.push(this);
    }
    postMessage(m: unknown) {
      this.sent.push(m);
    }
    terminate() {}
  }

  /** A fresh voice engine, with a voice server that answers the wake call and fails every line (with `failure` as its body). */
  async function voice(saveData = false, failure = "{}") {
    FakeWorker.made = [];
    vi.resetModules();
    vi.stubGlobal("Worker", FakeWorker);
    Object.defineProperty(navigator, "connection", { value: { saveData }, configurable: true });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => (url.includes("warm=1") ? new Response(null, { status: 204 }) : new Response(failure, { status: 503 }))),
    );
    const { getBrowserVoice } = await import("./browser");
    const engine = getBrowserVoice();
    engine.load();
    await vi.waitFor(() => expect(engine.mode).toBe("natural"));
    return engine;
  }

  beforeEach(() => vi.useRealTimers());
  afterEach(() => {
    Reflect.deleteProperty(navigator, "connection");
  });

  it("does not load Kokoro at startup", async () => {
    await voice();
    await new Promise((r) => setTimeout(r, 20));
    expect(FakeWorker.made).toHaveLength(0);
  });

  it("loads Kokoro after the first Chatterbox failure", async () => {
    const engine = await voice();
    await engine.speak("Hello there").catch(() => {}); // jsdom has no device voice: the fallback fails, and that is not what is tested here
    expect(FakeWorker.made).toHaveLength(1);
    expect(FakeWorker.made[0].sent).toEqual([{ type: "load" }]);
  });

  it("does not load Kokoro when the voice server is paused or not set up", async () => {
    for (const error of ["paused", "unconfigured"]) {
      const engine = await voice(false, JSON.stringify({ error }));
      await engine.speak("Hello there").catch(() => {}); // jsdom has no device voice: the fallback fails, and that is not what is tested here
      await engine.speak("And again").catch(() => {}); // jsdom has no device voice: the fallback fails, and that is not what is tested here
      await new Promise((r) => setTimeout(r, 20));
      expect(FakeWorker.made).toHaveLength(0);
    }
  });

  it("stops the keep-warm pings after 10 minutes without activity and starts them again on activity", async () => {
    vi.useFakeTimers();
    try {
      FakeWorker.made = [];
      vi.resetModules();
      vi.stubGlobal("Worker", FakeWorker);
      const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
      vi.stubGlobal("fetch", fetchMock);
      const { getBrowserVoice, noteVoiceActivity } = await import("./browser");
      getBrowserVoice();
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      noteVoiceActivity();
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps pinging for as long as hearing is on", async () => {
    vi.useFakeTimers();
    try {
      FakeWorker.made = [];
      vi.resetModules();
      vi.stubGlobal("Worker", FakeWorker);
      const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
      vi.stubGlobal("fetch", fetchMock);
      const { getBrowserVoice, setHearingOn } = await import("./browser");
      getBrowserVoice();
      setHearingOn(true);
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(fetchMock).toHaveBeenCalledTimes(15);
      setHearingOn(false);
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(18);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the voice server warm while the page is visible", async () => {
    vi.useFakeTimers();
    try {
      FakeWorker.made = [];
      vi.resetModules();
      vi.stubGlobal("Worker", FakeWorker);
      const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
      vi.stubGlobal("fetch", fetchMock);
      const { getBrowserVoice } = await import("./browser");
      getBrowserVoice();
      await vi.advanceTimersByTimeAsync(239_000);
      expect(fetchMock).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0]).toMatchObject(["/api/speak?warm=1", { method: "POST" }]);
      await vi.advanceTimersByTimeAsync(240_000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("never loads Kokoro with saveData", async () => {
    const engine = await voice(true);
    await engine.speak("Hello there").catch(() => {}); // jsdom has no device voice: the fallback fails, and that is not what is tested here
    await engine.speak("And again").catch(() => {}); // jsdom has no device voice: the fallback fails, and that is not what is tested here
    await new Promise((r) => setTimeout(r, 20));
    expect(FakeWorker.made).toHaveLength(0);
  });
});

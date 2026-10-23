import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkerLike } from "@/lib/worker-like";
import { lazyWorker, warmServer } from "./browser";

afterEach(() => vi.unstubAllGlobals());

describe("warmServer", () => {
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

  it("is true when the server answers that it's ready", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    expect(await warmServer()).toBe(true);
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

  /** A fresh voice engine, with a voice server that answers the wake call and fails every line. */
  async function voice(saveData = false) {
    FakeWorker.made = [];
    vi.resetModules();
    vi.stubGlobal("Worker", FakeWorker);
    Object.defineProperty(navigator, "connection", { value: { saveData }, configurable: true });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => (url.includes("warm=1") ? new Response(null, { status: 204 }) : new Response("{}", { status: 503 }))),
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
    await engine.speak("Hello there");
    expect(FakeWorker.made).toHaveLength(1);
    expect(FakeWorker.made[0].sent).toEqual([{ type: "load" }]);
  });

  it("never loads Kokoro with saveData", async () => {
    const engine = await voice(true);
    await engine.speak("Hello there");
    await engine.speak("And again");
    await new Promise((r) => setTimeout(r, 20));
    expect(FakeWorker.made).toHaveLength(0);
  });
});

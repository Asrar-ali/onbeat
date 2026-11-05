import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LAZY_SCREENS_DELAY_MS, PRECACHE_DELAY_MS, SwRegister, setUpOfflineShell } from "./sw-register";

function fakeWorkers(over: Record<string, unknown> = {}) {
  const active = { postMessage: vi.fn() };
  const workers = {
    register: vi.fn(async () => ({})),
    ready: Promise.resolve({ active }),
    getRegistrations: vi.fn(async () => [] as { active?: { scriptURL: string }; unregister: () => Promise<boolean> }[]),
    ...over,
  };
  Object.defineProperty(navigator, "serviceWorker", { value: workers, configurable: true });
  return { workers, active };
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "serviceWorker");
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("setUpOfflineShell", () => {
  it("does nothing where service workers don't exist", async () => {
    expect("serviceWorker" in navigator).toBe(false);
    await expect(setUpOfflineShell()).resolves.toBeUndefined();
    render(<SwRegister />);
  });

  it("does not set itself up on the partner page: the other person is a visitor, and the page's link holds a key", async () => {
    const { workers } = fakeWorkers();
    window.history.pushState({}, "", "/p/ABC234?k=secret");
    try {
      await setUpOfflineShell();
    } finally {
      window.history.pushState({}, "", "/");
    }
    expect(workers.register).not.toHaveBeenCalled();
    expect(workers.getRegistrations).not.toHaveBeenCalled();
  });

  it("registers /sw.js for the whole site and tells it what the page loaded", async () => {
    const { workers, active } = fakeWorkers();
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([
      { name: `${location.origin}/_next/static/chunks/main.js` },
      { name: "https://huggingface.co/model.onnx" },
    ] as unknown as PerformanceEntryList);
    await setUpOfflineShell();
    expect(workers.register).toHaveBeenCalledTimes(1);
    expect(workers.register).toHaveBeenCalledWith("/sw.js", { scope: "/", updateViaCache: "none" });
    expect(active.postMessage).toHaveBeenCalledWith({
      type: "warm",
      page: "/",
      assets: [`${location.origin}/_next/static/chunks/main.js`],
    });
  });

  it("asks the worker to keep the pages about OnBeat a few seconds later, not at once", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { active } = fakeWorkers();
      await setUpOfflineShell();
      expect(active.postMessage).not.toHaveBeenCalledWith({ type: "precache" });
      vi.advanceTimersByTime(PRECACHE_DELAY_MS + 10);
      expect(active.postMessage).toHaveBeenCalledWith({ type: "precache" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks the worker to keep the files of the on-demand screens only after the pages, long after the page is up", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { active } = fakeWorkers();
      await setUpOfflineShell();
      expect(LAZY_SCREENS_DELAY_MS).toBeGreaterThan(PRECACHE_DELAY_MS);
      vi.advanceTimersByTime(PRECACHE_DELAY_MS + 10);
      expect(active.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "lazy" }));
      vi.advanceTimersByTime(LAZY_SCREENS_DELAY_MS);
      expect(active.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "lazy" }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends nothing later once the component is gone", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { active } = fakeWorkers();
      const { unmount } = render(<SwRegister />);
      await vi.waitFor(() => expect(active.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: "warm" })));
      unmount();
      vi.advanceTimersByTime(LAZY_SCREENS_DELAY_MS + PRECACHE_DELAY_MS);
      expect(active.postMessage).not.toHaveBeenCalledWith({ type: "precache" });
      expect(active.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "lazy" }));
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not ask for them from someone who asked the browser to save data", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true });
    try {
      const { active } = fakeWorkers();
      await setUpOfflineShell();
      vi.advanceTimersByTime(LAZY_SCREENS_DELAY_MS + 10);
      expect(active.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: "lazy" }));
    } finally {
      Reflect.deleteProperty(navigator, "connection");
      vi.useRealTimers();
    }
  });

  it("is started by the component, once, and renders nothing", async () => {
    const { workers } = fakeWorkers();
    const { container } = render(<SwRegister />);
    expect(container).toBeEmptyDOMElement();
    await vi.waitFor(() => expect(workers.register).toHaveBeenCalledTimes(1));
  });

  it("does not register outside production, and removes this site's worker left from a production run", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const ours = { active: { scriptURL: `${location.origin}/sw.js` }, unregister: vi.fn(async () => true) };
    const other = { active: { scriptURL: `${location.origin}/other-worker.js` }, unregister: vi.fn(async () => true) };
    const { workers } = fakeWorkers({ getRegistrations: vi.fn(async () => [ours, other]) });
    await setUpOfflineShell();
    expect(workers.register).not.toHaveBeenCalled();
    expect(ours.unregister).toHaveBeenCalledTimes(1);
    expect(other.unregister).not.toHaveBeenCalled();
  });

  it("stays quiet when registration fails (an insecure page, a blocked worker)", async () => {
    fakeWorkers({ register: vi.fn(async () => Promise.reject(new DOMException("blocked", "SecurityError"))) });
    await expect(setUpOfflineShell()).resolves.toBeUndefined();
  });
});

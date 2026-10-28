import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startKeepWarm as start, type KeepWarmOptions } from "./keep-warm";

/** Most tests are about the timing alone, so the idle limit is out of the way unless a test asks for it. */
const startKeepWarm = (opts: KeepWarmOptions) => start({ idleMs: Infinity, ...opts });
const startWithIdleLimit = start;

/** A document that is visible or hidden on the test's say-so. */
function fakeDoc(state: DocumentVisibilityState = "visible") {
  const target = new EventTarget();
  const doc = {
    visibilityState: state,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    show() {
      doc.visibilityState = "visible";
      target.dispatchEvent(new Event("visibilitychange"));
    },
    hide() {
      doc.visibilityState = "hidden";
      target.dispatchEvent(new Event("visibilitychange"));
    },
  };
  return doc;
}

const SECOND = 1000;

describe("startKeepWarm", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("pings warm every 240 s while visible, stops while hidden", async () => {
    const doc = fakeDoc();
    const ping = vi.fn(async () => true);
    startKeepWarm({ ping, doc });
    await vi.advanceTimersByTimeAsync(239 * SECOND);
    expect(ping).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1 * SECOND);
    expect(ping).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(240 * SECOND);
    expect(ping).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(960 * SECOND);
    expect(ping).toHaveBeenCalledTimes(6);

    doc.hide();
    await vi.advanceTimersByTimeAsync(3600 * SECOND);
    expect(ping).toHaveBeenCalledTimes(6);
  });

  it("when the page comes back after more than 240 s, pings at once and carries on every 240 s", async () => {
    const doc = fakeDoc();
    const ping = vi.fn(async () => true);
    startKeepWarm({ ping, doc });
    await vi.advanceTimersByTimeAsync(240 * SECOND);
    expect(ping).toHaveBeenCalledTimes(1);
    doc.hide();
    await vi.advanceTimersByTimeAsync(600 * SECOND);
    doc.show();
    await vi.advanceTimersByTimeAsync(0);
    expect(ping).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(239 * SECOND);
    expect(ping).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1 * SECOND);
    expect(ping).toHaveBeenCalledTimes(3);
  });

  it("when the page comes back soon, waits out the rest of the 240 s", async () => {
    const doc = fakeDoc();
    const ping = vi.fn(async () => true);
    startKeepWarm({ ping, doc });
    await vi.advanceTimersByTimeAsync(100 * SECOND);
    doc.hide();
    await vi.advanceTimersByTimeAsync(50 * SECOND);
    doc.show();
    await vi.advanceTimersByTimeAsync(0);
    expect(ping).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(89 * SECOND);
    expect(ping).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1 * SECOND);
    expect(ping).toHaveBeenCalledTimes(1);
  });

  it("starts hidden without pinging until the page is shown, then pings at once and every 240 s", async () => {
    const doc = fakeDoc("hidden");
    const ping = vi.fn(async () => true);
    startKeepWarm({ ping, doc });
    await vi.advanceTimersByTimeAsync(1000 * SECOND);
    expect(ping).not.toHaveBeenCalled();
    doc.show();
    await vi.advanceTimersByTimeAsync(0);
    expect(ping).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(240 * SECOND);
    expect(ping).toHaveBeenCalledTimes(2);
  });

  it("retries a failed ping once after 5 s, then waits for the next 240 s", async () => {
    const doc = fakeDoc();
    const ping = vi.fn(async () => false);
    startKeepWarm({ ping, doc });
    await vi.advanceTimersByTimeAsync(240 * SECOND);
    expect(ping).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4 * SECOND);
    expect(ping).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1 * SECOND);
    expect(ping).toHaveBeenCalledTimes(2);
    // The retry failed too: no third try until the regular time, 240 s after it.
    await vi.advanceTimersByTimeAsync(239 * SECOND);
    expect(ping).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1 * SECOND);
    expect(ping).toHaveBeenCalledTimes(3);
  });

  it("treats a ping that throws like a failed one, and a retry that works like any success", async () => {
    const doc = fakeDoc();
    const ping = vi.fn<() => Promise<boolean>>().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(true);
    startKeepWarm({ ping, doc });
    await vi.advanceTimersByTimeAsync(245 * SECOND);
    expect(ping).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(239 * SECOND);
    expect(ping).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1 * SECOND);
    expect(ping).toHaveBeenCalledTimes(3);
  });

  it("goes quiet when the page is hidden during the retry wait, and while a ping is still out", async () => {
    const doc = fakeDoc();
    let answer: (ok: boolean) => void = () => {};
    const ping = vi.fn(() => new Promise<boolean>((r) => (answer = r)));
    startKeepWarm({ ping, doc });
    await vi.advanceTimersByTimeAsync(240 * SECOND);
    expect(ping).toHaveBeenCalledTimes(1);
    doc.hide();
    answer(false);
    await vi.advanceTimersByTimeAsync(600 * SECOND);
    // Hidden when it failed: no retry.
    expect(ping).toHaveBeenCalledTimes(1);
    // Back while nothing is out and 600 s have gone: one ping at once, not two.
    doc.show();
    doc.hide();
    doc.show();
    await vi.advanceTimersByTimeAsync(0);
    expect(ping).toHaveBeenCalledTimes(2);
  });

  it("stops for good when told to", async () => {
    const doc = fakeDoc();
    const ping = vi.fn(async () => true);
    const { stop } = startKeepWarm({ ping, doc });
    stop();
    await vi.advanceTimersByTimeAsync(1000 * SECOND);
    doc.hide();
    doc.show();
    await vi.advanceTimersByTimeAsync(1000 * SECOND);
    expect(ping).not.toHaveBeenCalled();
  });

  it("stops pinging after 10 minutes without activity", async () => {
    const doc = fakeDoc();
    const ping = vi.fn(async () => true);
    startWithIdleLimit({ ping, doc });
    await vi.advanceTimersByTimeAsync(600 * SECOND);
    // 240 s and 480 s were within 10 minutes of the app opening; 720 s is not.
    expect(ping).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3600 * SECOND);
    expect(ping).toHaveBeenCalledTimes(2);
  });

  it("keeps going while there is activity, up to 10 minutes after the last of it", async () => {
    const doc = fakeDoc();
    const ping = vi.fn(async () => true);
    const keep = startWithIdleLimit({ ping, doc });
    await vi.advanceTimersByTimeAsync(500 * SECOND);
    keep.touch();
    await vi.advanceTimersByTimeAsync(600 * SECOND);
    // Pings at 240, 480, 720 and 960 s (460 s after the touch); 1200 s is 700 s after it.
    expect(ping).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(3600 * SECOND);
    expect(ping).toHaveBeenCalledTimes(4);
  });

  it("resumes on activity: one ping at once, then every 240 s again", async () => {
    const doc = fakeDoc();
    const ping = vi.fn(async () => true);
    const keep = startWithIdleLimit({ ping, doc });
    await vi.advanceTimersByTimeAsync(3600 * SECOND);
    expect(ping).toHaveBeenCalledTimes(2);
    keep.touch();
    await vi.advanceTimersByTimeAsync(0);
    expect(ping).toHaveBeenCalledTimes(3);
    // Further activity while it is running does not ping again.
    keep.touch();
    await vi.advanceTimersByTimeAsync(239 * SECOND);
    expect(ping).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1 * SECOND);
    expect(ping).toHaveBeenCalledTimes(4);
    // And it goes quiet again 10 minutes after that activity.
    await vi.advanceTimersByTimeAsync(3600 * SECOND);
    expect(ping).toHaveBeenCalledTimes(5);
  });

  it("does not ping on activity while the page is hidden, but does when it comes back", async () => {
    const doc = fakeDoc();
    const ping = vi.fn(async () => true);
    const keep = startWithIdleLimit({ ping, doc });
    await vi.advanceTimersByTimeAsync(3600 * SECOND);
    doc.hide();
    keep.touch();
    await vi.advanceTimersByTimeAsync(0);
    expect(ping).toHaveBeenCalledTimes(2);
    doc.show();
    await vi.advanceTimersByTimeAsync(0);
    expect(ping).toHaveBeenCalledTimes(3);
  });

  it("counts hearing being on as activity for as long as it lasts", async () => {
    const doc = fakeDoc();
    const ping = vi.fn(async () => true);
    let hearing = true;
    startWithIdleLimit({ ping, doc, active: () => hearing });
    await vi.advanceTimersByTimeAsync(3600 * SECOND);
    expect(ping).toHaveBeenCalledTimes(15);
    hearing = false;
    await vi.advanceTimersByTimeAsync(3600 * SECOND);
    // The last tick at which hearing was on counts as activity, so it runs for up to 10 minutes more.
    expect(ping.mock.calls.length).toBeLessThanOrEqual(18);
    const after = ping.mock.calls.length;
    await vi.advanceTimersByTimeAsync(3600 * SECOND);
    expect(ping).toHaveBeenCalledTimes(after);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { streamFetch } from "./fake-stream.test-util";
import { BACKOFF_CAP_MS, followStream, type StreamEvent } from "./sse-client";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

function follow(over: Partial<Parameters<typeof followStream>[0]> = {}, refusals: number[] = []) {
  const fake = streamFetch();
  fake.refuse(...refusals);
  const events: StreamEvent[] = [];
  const calls = { open: 0, down: [] as number[], gone: [] as number[], ended: 0 };
  const stop = followStream({
    url: "/api/partner/ABC234",
    headers: { "x-partner-key": "the-key" },
    fetchImpl: fake.fetch,
    onEvent: (e) => events.push(e),
    onOpen: () => calls.open++,
    onDown: (s) => calls.down.push(s),
    onGone: (s) => calls.gone.push(s),
    onEnded: () => calls.ended++,
    ...over,
  });
  return { fake, events, calls, stop };
}

describe("followStream", () => {
  it("opens the stream with the headers it is given and hands over each event, whole frames only", async () => {
    const { fake, events, calls } = follow();
    await tick();
    expect(fake.last.url).toBe("/api/partner/ABC234");
    expect(fake.last.headers).toMatchObject({ "x-partner-key": "the-key", accept: "text/event-stream" });
    expect(calls.open).toBe(1);
    fake.last.write('id: 1\ndata: {"t":"cap');
    await tick();
    expect(events).toEqual([]);
    fake.last.write('tion","text":"Hello"}\n\n: ping\n\n');
    fake.last.push({ t: "spoken", text: "Hi" }, "2");
    await tick();
    expect(events.map((e) => `${e.t}:${e.text}`)).toEqual(["caption:Hello", "spoken:Hi"]);
  });

  it("ended stops it for good", async () => {
    const { fake, calls } = follow();
    await tick();
    fake.last.push({ t: "ended" });
    await tick(60_000);
    expect(calls.ended).toBe(1);
    expect(fake.connections).toHaveLength(1);
  });

  it("opens again, carrying on from the last event, when the server closes it", async () => {
    const { fake, events } = follow();
    await tick();
    fake.last.push({ t: "spoken", text: "one" }, "7");
    await tick();
    fake.last.close();
    await tick(300);
    expect(fake.connections).toHaveLength(2);
    expect(fake.last.headers["last-event-id"]).toBe("7");
    fake.last.push({ t: "spoken", text: "two" }, "8");
    await tick();
    expect(events.map((e) => e.text)).toEqual(["one", "two"]);
  });

  it("a 429, then recovery: asks again after 1 s and the events flow", async () => {
    const { fake, events, calls } = follow({}, [429]);
    await tick();
    expect(calls.down).toEqual([429]);
    expect(fake.connections).toHaveLength(0);
    await tick(1000);
    expect(fake.connections).toHaveLength(1);
    expect(calls.open).toBe(1);
    fake.last.push({ t: "caption", text: "Back again" });
    await tick();
    expect(events.map((e) => e.text)).toEqual(["Back again"]);
  });

  it("backs off 1 s, 2 s, 4 s … to a cap of 30 s, and keeps trying", async () => {
    const times: number[] = [];
    const { calls } = follow({ onDown: () => times.push(Date.now()) }, Array(9).fill(503));
    await tick(250_000);
    expect(times.length).toBe(9);
    expect(times.slice(1).map((t, i) => t - times[i])).toEqual([1000, 2000, 4000, 8000, 16000, BACKOFF_CAP_MS, BACKOFF_CAP_MS, BACKOFF_CAP_MS]);
    void calls;
  });

  it("goes back to 1 s once a stream has opened", async () => {
    const { fake } = follow({}, [503, 503, 503]);
    // Refused at 0, 1 s and 3 s; the fourth try, at 7 s, opens.
    await tick(6999);
    expect(fake.connections).toHaveLength(0);
    await tick(1);
    expect(fake.connections).toHaveLength(1);
    fake.last.close();
    fake.refuse(503);
    // Closed on purpose: asked again after 250 ms (refused), then after 1 s, not 8 s.
    await tick(1249);
    expect(fake.connections).toHaveLength(1);
    await tick(1);
    expect(fake.connections).toHaveLength(2);
  });

  it("a network failure is tried again, not given up on", async () => {
    let fail = true;
    const events: StreamEvent[] = [];
    const down: number[] = [];
    const fake = streamFetch();
    followStream({
      url: "/x",
      onEvent: (e) => events.push(e),
      onDown: (s) => down.push(s),
      fetchImpl: ((...args: Parameters<typeof fetch>) => {
        if (fail) return Promise.reject(new TypeError("offline"));
        return fake.fetch(...args);
      }) as typeof fetch,
    });
    await tick();
    expect(down).toEqual([0]);
    fail = false;
    await tick(1100);
    fake.last.push({ t: "caption", text: "Online" });
    await tick();
    expect(events.map((e) => e.text)).toEqual(["Online"]);
  });

  it("404 and 403 are the end of it: it is told, and does not ask again", async () => {
    for (const status of [404, 403]) {
      const gone: number[] = [];
      const fake = streamFetch();
      fake.refuse(status, 200);
      const spy = vi.fn(fake.fetch);
      followStream({ url: "/x", fetchImpl: spy as typeof fetch, onEvent: () => {}, onGone: (s) => gone.push(s) });
      await tick(60_000);
      expect(gone).toEqual([status]);
      expect(spy).toHaveBeenCalledTimes(1);
    }
  });

  it("stop ends it at once and cancels the request", async () => {
    const { fake, stop, events } = follow();
    await tick();
    stop();
    expect(fake.last.closed).toBe(true);
    fake.last.push({ t: "caption", text: "too late" });
    await tick(60_000);
    expect(events).toEqual([]);
    expect(fake.connections).toHaveLength(1);
  });
});

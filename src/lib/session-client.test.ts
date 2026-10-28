import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchWithSession, resetSessionClient } from "./session-client";

const sessionError = () => new Response('{"error":"session"}', { status: 401, headers: { "content-type": "application/json" } });
const ok = (body = "{}") => new Response(body, { status: 200 });

/** The page's fetch: answers each call from the script, and records where it went. */
function script(...answers: (() => Response | Promise<Response>)[]) {
  let i = 0;
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const answer = answers[Math.min(i++, answers.length - 1)];
    return answer();
  });
  return { fn, calls, api: () => calls.filter((c) => c.url !== "/") };
}

beforeEach(() => {
  resetSessionClient();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("fetchWithSession", () => {
  it("passes an ordinary answer straight through, with one call", async () => {
    const s = script(() => ok("hello"));
    vi.stubGlobal("fetch", s.fn);
    const res = await fetchWithSession("/api/suggest", { method: "POST", body: "x" });
    expect(await res.text()).toBe("hello");
    expect(s.calls).toHaveLength(1);
  });

  it("a 401 session error re-mints once and retries once", async () => {
    const s = script(sessionError, () => ok("<html>"), () => ok("{}"));
    vi.stubGlobal("fetch", s.fn);
    const res = await fetchWithSession("/api/suggest", { method: "POST", body: "x" });
    expect(res.status).toBe(200);
    expect(s.calls.map((c) => c.url)).toEqual(["/api/suggest", "/", "/api/suggest"]);
    expect(s.calls[1].init).toMatchObject({ headers: { accept: "text/html" }, credentials: "same-origin" });
    // The retry is the same request.
    expect(s.calls[2].init).toMatchObject({ method: "POST", body: "x" });
  });

  it("concurrent 401s share one re-mint", async () => {
    let minted = false;
    const fn = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url) === "/") {
        await new Promise((r) => setTimeout(r, 10));
        minted = true;
        return ok("<html>");
      }
      return minted ? ok() : sessionError();
    });
    vi.stubGlobal("fetch", fn);
    const results = await Promise.all([fetchWithSession("/api/a"), fetchWithSession("/api/b"), fetchWithSession("/api/c")]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(fn.mock.calls.filter(([url]) => String(url) === "/")).toHaveLength(1);
    expect(fn).toHaveBeenCalledTimes(7);
  });

  it("a second 401 after re-mint is returned, not looped", async () => {
    const s = script(sessionError, () => ok("<html>"), sessionError);
    vi.stubGlobal("fetch", s.fn);
    const res = await fetchWithSession("/api/suggest", { method: "POST" });
    expect(res.status).toBe(401);
    expect(s.calls).toHaveLength(3);
  });

  it("doesn't keep re-minting for every later 401 when a re-mint didn't help", async () => {
    const s = script(sessionError);
    s.fn.mockImplementation(async (url: RequestInfo | URL) => (String(url) === "/" ? ok("<html>") : sessionError()));
    vi.stubGlobal("fetch", s.fn);
    await fetchWithSession("/api/suggest");
    await fetchWithSession("/api/suggest");
    await fetchWithSession("/api/suggest");
    expect(s.fn.mock.calls.filter(([url]) => String(url) === "/")).toHaveLength(1);
  });

  it("re-mints again once enough time has passed", async () => {
    vi.useFakeTimers();
    const fn = vi.fn(async (url: RequestInfo | URL) => (String(url) === "/" ? ok("<html>") : sessionError()));
    vi.stubGlobal("fetch", fn);
    await fetchWithSession("/api/suggest");
    vi.advanceTimersByTime(10 * 60_000);
    await fetchWithSession("/api/suggest");
    expect(fn.mock.calls.filter(([url]) => String(url) === "/")).toHaveLength(2);
  });

  it("leaves other 401s, and other statuses, alone", async () => {
    for (const res of [new Response("{}", { status: 401 }), new Response('{"error":"forbidden"}', { status: 403 }), new Response("", { status: 429 })]) {
      const s = script(() => res);
      vi.stubGlobal("fetch", s.fn);
      expect((await fetchWithSession("/api/x")).status).toBe(res.status);
      expect(s.calls).toHaveLength(1);
    }
  });

  it("returns the 401 when the re-mint can't be made", async () => {
    const fn = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url) === "/") throw new TypeError("offline");
      return sessionError();
    });
    vi.stubGlobal("fetch", fn);
    const res = await fetchWithSession("/api/x");
    expect(res.status).toBe(401);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("still hands back the original body to the caller of a 401 it passes on", async () => {
    const s = script(sessionError, () => ok("<html>"), sessionError);
    vi.stubGlobal("fetch", s.fn);
    const res = await fetchWithSession("/api/x");
    expect(await res.json()).toEqual({ error: "session" });
  });

  it("uses the fetch it is given for the request", async () => {
    const mine = vi.fn(async () => ok("mine"));
    vi.stubGlobal("fetch", vi.fn());
    const res = await fetchWithSession("/api/x", {}, mine);
    expect(await res.text()).toBe("mine");
    expect(mine).toHaveBeenCalledTimes(1);
  });
});

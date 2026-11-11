// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guard, type GuardResult } from "./guard";
import { createSession, SESSION_COOKIE } from "./session";

const CODE = "Blue-Heron-42";

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "test-secret-of-at-least-thirty-two-characters");
  vi.stubEnv("NODE_ENV", "test");
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function req(opts: { path?: string; method?: string; cookie?: string | null; origin?: string | null; site?: string } = {}): Request {
  const { path = "/api/suggest", method = "POST", host = "onbeat.test" } = { host: "onbeat.test", ...opts };
  const headers: Record<string, string> = { host };
  if (opts.cookie) headers.cookie = opts.cookie;
  const origin = opts.origin === undefined ? `https://${host}` : opts.origin;
  if (origin) headers.origin = origin;
  if (opts.site) headers["sec-fetch-site"] = opts.site;
  return new Request(`https://${host}${path}`, { method, headers });
}
const cookieOf = (token: string) => `${SESSION_COOKIE}=${token}`;

async function denied(result: Promise<GuardResult>) {
  const r = await result;
  if (r.ok) throw new Error("expected the guard to refuse");
  return { status: r.response.status, body: await r.response.json() };
}

describe("guard with ACCESS_CODE set", () => {
  beforeEach(() => vi.stubEnv("ACCESS_CODE", CODE));

  it("answers 401 access_code to a visitor with no session, and to one whose session never entered the code", async () => {
    expect(await denied(guard(req()))).toEqual({ status: 401, body: { error: "access_code" } });
    const plain = cookieOf(createSession().token);
    expect(await denied(guard(req({ cookie: plain })))).toEqual({ status: 401, body: { error: "access_code" } });
    expect(await denied(guard(req({ cookie: plain, path: "/api/agent" })))).toEqual({ status: 401, body: { error: "access_code" } });
  });

  it("lets a session that entered the code through", async () => {
    const ok = cookieOf(createSession(undefined, undefined, CODE).token);
    expect((await guard(req({ cookie: ok }))).ok).toBe(true);
  });

  it("stops accepting those sessions when the code changes", async () => {
    const ok = cookieOf(createSession(undefined, undefined, CODE).token);
    vi.stubEnv("ACCESS_CODE", "A-New-Code-7");
    expect(await denied(guard(req({ cookie: ok })))).toEqual({ status: 401, body: { error: "access_code" } });
  });

  it("keeps the health page and the partner view public", async () => {
    expect((await guard(req({ path: "/api/health", method: "GET", origin: null }))).ok).toBe(true);
    expect((await guard(req({ path: "/api/partner/ABC234", method: "GET", site: "same-origin", origin: null }))).ok).toBe(true);
  });

  it("lets a visitor with no session reach /api/access, from this site only", async () => {
    expect((await guard(req({ path: "/api/access" }))).ok).toBe(true);
    expect((await denied(guard(req({ path: "/api/access", origin: "https://evil.example" })))).status).toBe(403);
    expect((await denied(guard(req({ path: "/api/access", origin: null })))).status).toBe(403);
  });
});

describe("guard with ACCESS_CODE unset", () => {
  it("still answers 401 session, and asks nobody for a code", async () => {
    expect(await denied(guard(req()))).toEqual({ status: 401, body: { error: "session" } });
    expect((await guard(req({ cookie: cookieOf(createSession().token) }))).ok).toBe(true);
  });
});

describe("guard and the deployment-wide daily budget", () => {
  it("answers 429 daily_cap to every session once the group's total is used, and still serves other groups", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2031-03-03T12:00:00Z"));
    vi.stubEnv("GLOBAL_DAILY_DOCUMENT", "2");
    const a = cookieOf(createSession().token);
    const b = cookieOf(createSession().token);
    const c = cookieOf(createSession().token);
    expect((await guard(req({ cookie: a, path: "/api/document" }))).ok).toBe(true);
    expect((await guard(req({ cookie: b, path: "/api/document" }))).ok).toBe(true);
    expect(await denied(guard(req({ cookie: c, path: "/api/document" })))).toEqual({ status: 429, body: { error: "daily_cap" } });
    expect(await denied(guard(req({ cookie: a, path: "/api/document" })))).toEqual({ status: 429, body: { error: "daily_cap" } });
    expect((await guard(req({ cookie: c, path: "/api/suggest" }))).ok).toBe(true);
    // Next day, open again.
    vi.setSystemTime(new Date("2031-03-04T00:00:05Z"));
    expect((await guard(req({ cookie: c, path: "/api/document" }))).ok).toBe(true);
  });
});

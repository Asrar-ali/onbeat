// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guard, isSameOrigin, type GuardResult } from "./guard";
import { createSession, SESSION_COOKIE, verifySession } from "./session";

const DAY = 86_400_000;

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "test-secret-of-at-least-thirty-two-characters");
  vi.stubEnv("NODE_ENV", "test");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

/** A request the way the app's own page sends one: same origin, with a good cookie unless told otherwise. */
function req(
  opts: { path?: string; method?: string; cookie?: string | null; origin?: string | null; site?: string | null; host?: string } = {},
): Request {
  const { path = "/api/suggest", method = "POST", host = "onbeat.test" } = opts;
  const cookie = opts.cookie === undefined ? `${SESSION_COOKIE}=${createSession().token}` : opts.cookie;
  const origin = opts.origin === undefined ? `https://${host}` : opts.origin;
  const headers: Record<string, string> = { host };
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  if (opts.site) headers["sec-fetch-site"] = opts.site;
  return new Request(`https://${host}${path}`, { method, headers });
}

async function denied(result: Promise<GuardResult>) {
  const r = await result;
  if (r.ok) throw new Error("expected the guard to refuse");
  return { status: r.response.status, body: await r.response.json(), cache: r.response.headers.get("cache-control") };
}

describe("guard", () => {
  it("lets a same-origin request with a good cookie through", async () => {
    expect(await guard(req())).toEqual({ ok: true });
  });

  it("401 without cookie", async () => {
    expect(await denied(guard(req({ cookie: null })))).toEqual({ status: 401, body: { error: "session" }, cache: "no-store" });
    // A cookie that is not ours, or not ours alone, is no better.
    expect((await denied(guard(req({ cookie: "other=1" })))).status).toBe(401);
  });

  it("refuses a cookieless POST /api/warm", async () => {
    expect(await denied(guard(req({ path: "/api/warm", cookie: null })))).toEqual({ status: 401, body: { error: "session" }, cache: "no-store" });
    expect((await guard(req({ path: "/api/warm" }))).ok).toBe(true);
  });

  it("401 for a forged, tampered or expired cookie", async () => {
    const { token } = createSession();
    const [payload, sig] = token.split(".");
    const forged = Buffer.from(`attacker-session-id-0000.${Date.now() + 365 * DAY}`).toString("base64url");
    for (const bad of [`${forged}.${sig}`, `${payload}.${sig.slice(1)}x`, "garbage", `${payload}`]) {
      expect((await denied(guard(req({ cookie: `${SESSION_COOKIE}=${bad}` })))).status).toBe(401);
    }
    const old = createSession(Date.now() - 8 * DAY).token;
    expect((await denied(guard(req({ cookie: `${SESSION_COOKIE}=${old}` })))).body).toEqual({ error: "session" });
  });

  it("403 on foreign Origin", async () => {
    expect(await denied(guard(req({ origin: "https://evil.example" })))).toEqual({ status: 403, body: { error: "forbidden" }, cache: "no-store" });
    // "null" (a sandboxed frame) and a different port are foreign too.
    expect((await denied(guard(req({ origin: "null" })))).status).toBe(403);
    expect((await denied(guard(req({ origin: "https://onbeat.test:8443" })))).status).toBe(403);
  });

  it("checks the origin before the cookie", async () => {
    expect((await denied(guard(req({ origin: "https://evil.example", cookie: null })))).status).toBe(403);
  });

  it("no Origin passes only with Sec-Fetch-Site same-origin", async () => {
    expect((await denied(guard(req({ origin: null })))).status).toBe(403);
    expect((await denied(guard(req({ origin: null, site: "cross-site" })))).status).toBe(403);
    expect((await denied(guard(req({ origin: null, site: "same-site" })))).status).toBe(403);
    expect((await denied(guard(req({ origin: null, site: "none" })))).status).toBe(403);
    expect((await guard(req({ origin: null, site: "same-origin" }))).ok).toBe(true);
  });

  it("503 paused when the kill switch is set", async () => {
    vi.stubEnv("SUGGEST_DISABLED", "1");
    expect(await denied(guard(req({ path: "/api/suggest" })))).toEqual({ status: 503, body: { error: "paused" }, cache: "no-store" });
    // Only the route that was switched off.
    expect((await guard(req({ path: "/api/speak" }))).ok).toBe(true);
    expect((await guard(req({ path: "/api/assist" }))).ok).toBe(true);
    // Sentences from keywords are made by the same models, so the same switch stops them.
    expect((await denied(guard(req({ path: "/api/keywords" })))).status).toBe(503);
    vi.stubEnv("SUGGEST_DISABLED", "");
    expect((await guard(req({ path: "/api/keywords" }))).ok).toBe(true);
    vi.stubEnv("SPEAK_DISABLED", "1");
    expect((await guard(req({ path: "/api/suggest" }))).ok).toBe(true);
    expect((await denied(guard(req({ path: "/api/speak" })))).body).toEqual({ error: "paused" });
    // The voice wake-up is the same endpoint.
    expect((await denied(guard(req({ path: "/api/speak?warm=1" })))).status).toBe(503);
  });

  it("the agent's switch stops reading documents too", async () => {
    vi.stubEnv("AGENT_DISABLED", "1");
    expect((await denied(guard(req({ path: "/api/document" })))).status).toBe(503);
    expect((await guard(req({ path: "/api/suggest" }))).ok).toBe(true);
  });

  it("ASSIST_DISABLED, LEARN_DISABLED and TRANSCRIBE_DISABLED answer 503 for their routes only", async () => {
    const cases: [string, string[]][] = [
      ["ASSIST_DISABLED", ["/api/assist"]],
      ["LEARN_DISABLED", ["/api/learn", "/api/notes-from-document"]],
      ["TRANSCRIBE_DISABLED", ["/api/transcribe"]],
    ];
    for (const [name, paths] of cases) {
      vi.stubEnv(name, "1");
      for (const path of paths) expect(await denied(guard(req({ path })))).toEqual({ status: 503, body: { error: "paused" }, cache: "no-store" });
      expect((await guard(req({ path: "/api/suggest" }))).ok).toBe(true);
      for (const other of cases.flatMap(([, p]) => p).filter((p) => !paths.includes(p))) expect((await guard(req({ path: other }))).ok).toBe(true);
      vi.stubEnv(name, "");
    }
  });

  it("every newly capped route returns the daily_cap 429 past its cap", async () => {
    const routes: [string, string][] = [
      ["/api/keywords", "DAILY_KEYWORDS_CAP"],
      ["/api/document", "DAILY_DOCUMENT_CAP"],
      ["/api/assist", "DAILY_ASSIST_CAP"],
      ["/api/learn", "DAILY_LEARN_CAP"],
      ["/api/notes-from-document", "DAILY_NOTES_CAP"],
      ["/api/transcribe", "DAILY_TRANSCRIBE_CAP"],
    ];
    for (const [path, name] of routes) {
      vi.stubEnv(name, "2");
      const cookie = `${SESSION_COOKIE}=${createSession().token}`;
      for (let i = 0; i < 2; i++) expect((await guard(req({ path, cookie }))).ok).toBe(true);
      expect(await denied(guard(req({ path, cookie })))).toEqual({ status: 429, body: { error: "daily_cap" }, cache: "no-store" });
    }
  });

  it("an unauthenticated caller learns nothing about the kill switch", async () => {
    vi.stubEnv("SUGGEST_DISABLED", "1");
    expect((await denied(guard(req({ cookie: null })))).status).toBe(401);
  });

  it("daily cap returns 429", async () => {
    vi.stubEnv("DAILY_SUGGEST_CAP", "3");
    const cookie = `${SESSION_COOKIE}=${createSession().token}`;
    for (let i = 0; i < 3; i++) expect((await guard(req({ cookie }))).ok).toBe(true);
    expect(await denied(guard(req({ cookie })))).toEqual({ status: 429, body: { error: "daily_cap" }, cache: "no-store" });
    // Another session has its own day.
    expect((await guard(req())).ok).toBe(true);
  });

  it("429 past the per-minute limit, counted per session", async () => {
    const cookie = `${SESSION_COOKIE}=${createSession().token}`;
    for (let i = 0; i < 5; i++) expect((await guard(req({ path: "/api/notes-from-document", cookie }))).ok).toBe(true);
    expect(await denied(guard(req({ path: "/api/notes-from-document", cookie })))).toEqual({
      status: 429,
      body: { error: "rate_limited" },
      cache: "no-store",
    });
    // The same address with a new session starts again; the route's own per-address limit still applies.
    expect((await guard(req({ path: "/api/notes-from-document" }))).ok).toBe(true);
  });

  it("refuses a path no quota knows, rather than letting a session through to it", async () => {
    expect(await denied(guard(req({ path: "/api/new-thing" })))).toEqual({ status: 404, body: { error: "not_found" }, cache: "no-store" });
    expect((await denied(guard(req({ path: "/api/new-thing", cookie: null })))).status).toBe(401);
  });

  it("reads an encoded path the way the router does", async () => {
    vi.stubEnv("SUGGEST_DISABLED", "1");
    expect((await denied(guard(req({ path: "/api/%73uggest" })))).status).toBe(503);
    expect((await denied(guard(req({ path: "/%61pi/%73uggest" })))).status).toBe(503);
  });

  it("re-issues the cookie when under 3.5 days remain, keeping the session", async () => {
    const old = createSession(Date.now() - 4 * DAY);
    const result = await guard(req({ cookie: `${SESSION_COOKIE}=${old.token}` }));
    expect(result.ok).toBe(true);
    const header = (result as { setCookie?: string }).setCookie!;
    expect(header).toMatch(/^onbeat_s=[^;]+; Path=\/; Max-Age=604800; HttpOnly; SameSite=Strict$/);
    const fresh = verifySession(header.split(";")[0].split("=")[1]);
    expect(fresh?.id).toBe(old.session.id);
    expect(fresh!.expires - Date.now()).toBeGreaterThan(6.9 * DAY);
  });

  it("marks the cookie Secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const old = createSession(Date.now() - 4 * DAY);
    const result = await guard(req({ cookie: `${SESSION_COOKIE}=${old.token}` }));
    expect((result as { setCookie?: string }).setCookie).toMatch(/; Secure$/);
  });

  it("refuses everything in production when no secret is set", async () => {
    const { token } = createSession();
    vi.stubEnv("SESSION_SECRET", "");
    vi.stubEnv("NODE_ENV", "production");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await denied(guard(req({ cookie: `${SESSION_COOKIE}=${token}` })))).status).toBe(401);
  });
});

describe("isSameOrigin (kept for the routes)", () => {
  it("still lets a request with no Origin through", () => {
    expect(isSameOrigin(new Request("http://localhost/api/suggest", { headers: { host: "localhost" } }))).toBe(true);
    expect(isSameOrigin(new Request("http://localhost/api/suggest", { headers: { host: "localhost", origin: "https://evil.example" } }))).toBe(false);
  });
});

describe("guard: the partner view", () => {
  let n = 0;
  /** A room code nobody else in this file has used, so each test counts its own minute. */
  const room = () => `T${(++n).toString(36).toUpperCase().padStart(4, "A")}K`;

  it("lets the other person's phone in with no session cookie, from this site only", async () => {
    const code = room();
    expect((await guard(req({ path: `/api/partner/${code}?k=secret`, cookie: null }))).ok).toBe(true);
    expect((await guard(req({ path: `/api/partner/${code}?k=secret`, method: "GET", cookie: null, origin: null, site: "same-origin" }))).ok).toBe(true);
    expect((await denied(guard(req({ path: `/api/partner/${code}`, cookie: null, origin: "https://evil.example" })))).status).toBe(403);
    expect((await denied(guard(req({ path: `/api/partner/${code}`, cookie: null, origin: null })))).status).toBe(403);
  });

  /** A request from one address, with no cookie. */
  const from = (ip: string, code = room()) =>
    new Request(`https://onbeat.test/api/partner/${code}`, { method: "POST", headers: { host: "onbeat.test", origin: "https://onbeat.test", "x-forwarded-for": ip } });

  it("counts 120 requests a minute for each address, across rooms, and then says 429", async () => {
    for (let i = 0; i < 120; i++) expect((await guard(from("203.0.113.7"))).ok, `request ${i + 1}`).toBe(true);
    expect(await denied(guard(from("203.0.113.7")))).toEqual({ status: 429, body: { error: "rate_limited" }, cache: "no-store" });
    // Another address has its own count.
    expect((await guard(from("203.0.113.8"))).ok).toBe(true);
  });

  it("does not count a room's own limit: that is the route's, spent only by requests with the right key", async () => {
    const code = room();
    for (let i = 0; i < 100; i++) expect((await guard(from("203.0.113.9", code))).ok).toBe(true);
  });

  it("keeps the person's endpoint behind the session cookie", async () => {
    expect((await denied(guard(req({ path: "/api/partner", cookie: null })))).status).toBe(401);
    expect((await guard(req({ path: "/api/partner" }))).ok).toBe(true);
    // A path that is not a room code is no room: it needs a cookie and then is not found.
    expect((await denied(guard(req({ path: "/api/partner/abc", cookie: null })))).status).toBe(401);
    expect((await denied(guard(req({ path: "/api/partner/abc" })))).status).toBe(404);
  });

  describe("/api/health and /api/report", () => {
    const monitor = (ip: string) => new Request("https://onbeat.test/api/health", { headers: { host: "onbeat.test", "x-forwarded-for": ip } });

    it("lets an uptime monitor read the health page with no cookie and no Origin, at 60 a minute per address", async () => {
      for (let i = 0; i < 60; i++) expect((await guard(monitor("203.0.113.40"))).ok).toBe(true);
      expect(await denied(guard(monitor("203.0.113.40")))).toEqual({ status: 429, body: { error: "rate_limited" }, cache: "no-store" });
      expect((await guard(monitor("203.0.113.41"))).ok).toBe(true);
    });

    it("keeps error reports behind the session cookie and the same site, at 20 a minute per session", async () => {
      expect((await denied(guard(req({ path: "/api/report", cookie: null })))).status).toBe(401);
      expect((await denied(guard(req({ path: "/api/report", origin: "https://evil.example" })))).status).toBe(403);
      const cookie = `${SESSION_COOKIE}=${createSession().token}`;
      for (let i = 0; i < 20; i++) expect((await guard(req({ path: "/api/report", cookie }))).ok).toBe(true);
      expect(await denied(guard(req({ path: "/api/report", cookie })))).toEqual({ status: 429, body: { error: "rate_limited" }, cache: "no-store" });
    });

    it("does not open any other route to a cookieless caller", async () => {
      expect((await denied(guard(req({ path: "/api/health/x", cookie: null })))).status).toBe(401);
      expect((await denied(guard(req({ path: "/api/healthz", cookie: null })))).status).toBe(401);
    });
  });

  it("503 for both when PARTNER_DISABLED is set, and only for them", async () => {
    vi.stubEnv("PARTNER_DISABLED", "1");
    expect((await denied(guard(req({ path: `/api/partner/${room()}`, cookie: null })))).body).toEqual({ error: "paused" });
    expect((await denied(guard(req({ path: "/api/partner" })))).status).toBe(503);
    expect((await guard(req({ path: "/api/suggest" }))).ok).toBe(true);
  });
});

describe("guard: private mode and a quota store that is down (final review)", () => {
  it("ROUTER_PRIVATE_MODE=1 refuses transcription, which is a cloud service", async () => {
    vi.stubEnv("ROUTER_PRIVATE_MODE", "1");
    expect(await denied(guard(req({ path: "/api/transcribe" })))).toEqual({ status: 503, body: { error: "paused" }, cache: "no-store" });
    // Replies still run on the local model.
    expect((await guard(req({ path: "/api/suggest" }))).ok).toBe(true);
  });

  it("ROUTER_PRIVATE_MODE=1 refuses the voice unless MODAL_SPEAK_URL is on this machine or network", async () => {
    vi.stubEnv("ROUTER_PRIVATE_MODE", "1");
    for (const url of ["", "https://x--onbeat-voice-voice-web.modal.run", "https://localhost.evil.example", "http://127.0.0.1.evil.example:8000"]) {
      vi.stubEnv("MODAL_SPEAK_URL", url);
      expect((await denied(guard(req({ path: "/api/speak" })))).status, url).toBe(503);
      expect((await denied(guard(req({ path: "/api/speak?warm=1" })))).status, url).toBe(503);
    }
    for (const url of ["http://localhost:8000", "http://127.0.0.1:8000", "http://[::1]:8000", "http://voice.local:8000"]) {
      vi.stubEnv("MODAL_SPEAK_URL", url);
      expect((await guard(req({ path: "/api/speak" }))).ok, url).toBe(true);
    }
  });

  it("the ElevenLabs voice list is paused by ELEVENLABS_DISABLED and by private mode, and open otherwise", async () => {
    expect((await guard(req({ path: "/api/voices" }))).ok).toBe(true);
    vi.stubEnv("ELEVENLABS_DISABLED", "1");
    expect((await denied(guard(req({ path: "/api/voices" })))).body).toEqual({ error: "paused" });
    // Spoken lines are not stopped by it: they fall back to the OnBeat voice.
    expect((await guard(req({ path: "/api/speak" }))).ok).toBe(true);
    vi.unstubAllEnvs();
    vi.stubEnv("ROUTER_PRIVATE_MODE", "1");
    expect((await denied(guard(req({ path: "/api/voices" })))).status).toBe(503);
  });

  it("asking which caption service is in use (GET /api/transcribe) is paused with the captions, in private mode, and open otherwise", async () => {
    expect((await guard(req({ path: "/api/transcribe", method: "GET" }))).ok).toBe(true);
    vi.stubEnv("TRANSCRIBE_DISABLED", "1");
    expect((await denied(guard(req({ path: "/api/transcribe", method: "GET" })))).body).toEqual({ error: "paused" });
    vi.unstubAllEnvs();
    vi.stubEnv("ROUTER_PRIVATE_MODE", "1");
    expect((await denied(guard(req({ path: "/api/transcribe", method: "GET" })))).status).toBe(503);
  });

  it("is unchanged when private mode is off", async () => {
    vi.stubEnv("MODAL_SPEAK_URL", "https://x--onbeat-voice-voice-web.modal.run");
    expect((await guard(req({ path: "/api/speak" }))).ok).toBe(true);
    expect((await guard(req({ path: "/api/transcribe" }))).ok).toBe(true);
  });

  it("answers 503 paused (not a pass) for a costly route when the quota store errors", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://eu1-example-1234.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "t");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("nope", { status: 500 }));
    expect(await denied(guard(req({ path: "/api/agent" })))).toEqual({ status: 503, body: { error: "paused" }, cache: "no-store" });
    expect((await guard(req({ path: "/api/suggest" }))).ok).toBe(true);
    vi.restoreAllMocks();
  });
});

// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStore } from "./quota";
import {
  allowNewSession,
  createSession,
  readSessionCookie,
  refreshSession,
  sessionCookie,
  sessionSecret,
  verifySession,
} from "./session";

const DAY = 86_400_000;
const T0 = 1_800_000_000_000;

const devState = () => delete (globalThis as Record<symbol, unknown>)[Symbol.for("onbeat.devSession")];

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "test-secret-of-at-least-thirty-two-characters");
  devState();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("session token", () => {
  it("round-trips a token", () => {
    const { token, session } = createSession(T0);
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(verifySession(token, T0 + 1000)).toEqual(session);
    expect(session.expires).toBe(T0 + 7 * DAY);
    expect(session.id).toMatch(/^[A-Za-z0-9_-]{16,}$/);
  });

  it("gives each session its own id", () => {
    expect(createSession(T0).session.id).not.toBe(createSession(T0).session.id);
  });

  it("rejects a tampered token", () => {
    const { token } = createSession(T0);
    const [payload, sig] = token.split(".");
    // A different id or expiry under the old signature.
    const forged = Buffer.from(`someone-else-0000000000.${T0 + 365 * DAY}`).toString("base64url");
    expect(verifySession(`${forged}.${sig}`, T0)).toBeNull();
    // The right payload under a wrong or missing signature.
    expect(verifySession(`${payload}.${"A".repeat(sig.length)}`, T0)).toBeNull();
    expect(verifySession(`${payload}.`, T0)).toBeNull();
    expect(verifySession(payload, T0)).toBeNull();
    // A token signed with another secret.
    vi.stubEnv("SESSION_SECRET", "a-completely-different-secret-value-here");
    expect(verifySession(token, T0)).toBeNull();
  });

  it("rejects junk without throwing", () => {
    for (const junk of [undefined, "", ".", "..", "a.b.c", "%%%.%%%", "x".repeat(5000)]) expect(verifySession(junk, T0)).toBeNull();
  });

  it("rejects an expired token", () => {
    const { token, session } = createSession(T0);
    expect(verifySession(token, session.expires - 1)).not.toBeNull();
    expect(verifySession(token, session.expires)).toBeNull();
    expect(verifySession(token, session.expires + DAY)).toBeNull();
  });

  it("re-issues when under 3.5 days remain", () => {
    const { token, session } = createSession(T0);
    // 3.5 days or more left: keep the cookie.
    expect(refreshSession(token, T0 + 3 * DAY)).toBeNull();
    expect(refreshSession(token, T0 + 3.5 * DAY)).toBeNull();
    // Under 3.5 days left: same session id, a fresh 7 days.
    const now = T0 + 3.5 * DAY + 1;
    const next = refreshSession(token, now);
    expect(next).not.toBeNull();
    expect(next!.session).toEqual({ id: session.id, expires: now + 7 * DAY });
    expect(verifySession(next!.token, now)).toEqual(next!.session);
    // An expired or invalid token is not revived.
    expect(refreshSession(token, session.expires + 1)).toBeNull();
    expect(refreshSession("junk", now)).toBeNull();
  });
});

describe("session cookie", () => {
  it("is HttpOnly, SameSite=Strict, site-wide and lasts 7 days", () => {
    const { token } = createSession(T0);
    const header = sessionCookie(token, { secure: false });
    expect(header).toBe(`onbeat_s=${token}; Path=/; Max-Age=604800; HttpOnly; SameSite=Strict`);
    expect(sessionCookie(token, { secure: true })).toBe(`${header}; Secure`);
  });

  it("is read from the Cookie header", () => {
    expect(readSessionCookie("a=1; onbeat_s=abc.def; b=2")).toBe("abc.def");
    expect(readSessionCookie("onbeat_s=abc.def")).toBe("abc.def");
    expect(readSessionCookie("xonbeat_s=nope; other=1")).toBeUndefined();
    expect(readSessionCookie(null)).toBeUndefined();
  });
});

describe("new session limit", () => {
  it("caps new sessions at 30 per IP per hour", async () => {
    let t = 0;
    const store = memoryStore(() => t);
    for (let i = 0; i < 30; i++) expect(await allowNewSession("1.2.3.4", { store })).toBe(true);
    expect(await allowNewSession("1.2.3.4", { store })).toBe(false);
    // Another address has its own allowance.
    expect(await allowNewSession("5.6.7.8", { store })).toBe(true);
    t = 3_600_001;
    expect(await allowNewSession("1.2.3.4", { store })).toBe(true);
  });

  it("counts in Upstash when it is set, under a keyed hash so no address leaves the server", async () => {
    const sent: string[] = [];
    let over = false;
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      sent.push(String(init?.body));
      return Response.json([{ result: "OK" }, { result: over ? 31 : 1 }]);
    }) as unknown as typeof fetch;
    const env = { UPSTASH_REDIS_REST_URL: "https://x.upstash.io", UPSTASH_REDIS_REST_TOKEN: "t" };
    expect(await allowNewSession("203.0.113.9", { env, fetchImpl })).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("onbeat:mint:");
    expect(sent[0]).not.toContain("203.0.113.9");
    // The same address is the same key; another secret gives another key.
    await allowNewSession("203.0.113.9", { env, fetchImpl });
    expect(JSON.parse(sent[1])[1][1]).toBe(JSON.parse(sent[0])[1][1]);
    vi.stubEnv("SESSION_SECRET", "a-completely-different-secret-value-here");
    await allowNewSession("203.0.113.9", { env, fetchImpl });
    expect(JSON.parse(sent[2])[1][1]).not.toBe(JSON.parse(sent[0])[1][1]);
    // Past 30 in the shared count, no more sessions.
    over = true;
    expect(await allowNewSession("203.0.113.9", { env, fetchImpl })).toBe(false);
  });

  it("issues nothing without a secret", async () => {
    vi.stubEnv("SESSION_SECRET", "");
    vi.stubEnv("NODE_ENV", "production");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await allowNewSession("1.2.3.4", { store: memoryStore() })).toBe(false);
  });
});

describe("session secret", () => {
  it("uses SESSION_SECRET when set", () => {
    expect(sessionSecret()).toBe("test-secret-of-at-least-thirty-two-characters");
  });

  it("in development without it, uses one random per-process secret and warns once", () => {
    vi.stubEnv("SESSION_SECRET", "");
    vi.stubEnv("NODE_ENV", "development");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const first = sessionSecret();
    expect(first).toMatch(/.{32,}/);
    expect(sessionSecret()).toBe(first);
    expect(warn).toHaveBeenCalledTimes(1);
    // The token still round-trips with it.
    const { token, session } = createSession(T0);
    expect(verifySession(token, T0)).toEqual(session);
  });

  it("counts a secret shorter than 16 characters as missing", () => {
    vi.stubEnv("SESSION_SECRET", "too-short");
    vi.stubEnv("NODE_ENV", "production");
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(sessionSecret()).toBeNull();
  });

  it("in production without it, refuses to sign anything", () => {
    vi.stubEnv("SESSION_SECRET", "");
    vi.stubEnv("NODE_ENV", "production");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(sessionSecret()).toBeNull();
    expect(sessionSecret()).toBeNull();
    expect(error).toHaveBeenCalledTimes(1);
    expect(() => createSession(T0)).toThrow();
    expect(verifySession("anything.at-all", T0)).toBeNull();
  });
});

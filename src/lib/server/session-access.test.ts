// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryStore } from "./quota";
import { accessCodeMatches, allowAccessAttempt, createSession, hasAccess, refreshSession, verifySession } from "./session";

const DAY = 86_400_000;
const T0 = 1_800_000_000_000;

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "test-secret-of-at-least-thirty-two-characters");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the access flag in the session", () => {
  it("is not there when no code was entered, and everyone has access when ACCESS_CODE is unset", () => {
    const { token } = createSession(T0);
    const session = verifySession(token, T0)!;
    expect(session.access).toBeUndefined();
    expect(hasAccess(session, {})).toBe(true);
    expect(hasAccess(session, { ACCESS_CODE: "" })).toBe(true);
  });

  it("is refused when ACCESS_CODE is set and the session has no flag", () => {
    const session = verifySession(createSession(T0).token, T0)!;
    expect(hasAccess(session, { ACCESS_CODE: "open-sesame" })).toBe(false);
  });

  it("is accepted for a session made with the right code, and survives a round trip and a renewal", () => {
    const { token } = createSession(T0, undefined, "open-sesame");
    const session = verifySession(token, T0)!;
    expect(hasAccess(session, { ACCESS_CODE: "open-sesame" })).toBe(true);
    const renewed = refreshSession(token, T0 + 5 * DAY)!;
    expect(hasAccess(verifySession(renewed.token, T0 + 5 * DAY)!, { ACCESS_CODE: "open-sesame" })).toBe(true);
  });

  it("stops working when ACCESS_CODE changes, and the token never carries the code", () => {
    const { token } = createSession(T0, undefined, "open-sesame");
    const session = verifySession(token, T0)!;
    expect(hasAccess(session, { ACCESS_CODE: "another-code" })).toBe(false);
    expect(Buffer.from(token.split(".")[0], "base64url").toString()).not.toContain("open-sesame");
    expect(token).not.toContain("open-sesame");
    // And a different SESSION_SECRET gives a different tag, so a flag can't be lifted from one deployment to another.
    vi.stubEnv("SESSION_SECRET", "a-completely-different-secret-value-here");
    expect(verifySession(token, T0)).toBeNull();
  });

  it("can't be added to a token by hand: the flag is inside the signature", () => {
    const plain = createSession(T0).token;
    const flagged = createSession(T0, undefined, "open-sesame").token;
    const forged = `${flagged.split(".")[0]}.${plain.split(".")[1]}`;
    expect(verifySession(forged, T0)).toBeNull();
  });
});

describe("accessCodeMatches", () => {
  it("accepts the code, ignoring spaces around what was typed, and nothing else", () => {
    const env = { ACCESS_CODE: "Blue-Heron-42" };
    expect(accessCodeMatches("Blue-Heron-42", env)).toBe(true);
    expect(accessCodeMatches("  Blue-Heron-42 ", env)).toBe(true);
    for (const bad of ["blue-heron-42", "Blue-Heron-4", "Blue-Heron-422", "", "x".repeat(10_000)]) expect(accessCodeMatches(bad, env), bad.slice(0, 20)).toBe(false);
  });
  it("accepts nothing when ACCESS_CODE is unset", () => {
    expect(accessCodeMatches("", {})).toBe(false);
    expect(accessCodeMatches("anything", {})).toBe(false);
  });
});

describe("allowAccessAttempt", () => {
  it("allows 10 tries per address in 10 minutes", async () => {
    let t = 0;
    const store = memoryStore(() => t);
    for (let i = 0; i < 10; i++) expect(await allowAccessAttempt("1.2.3.4", { store })).toBe(true);
    expect(await allowAccessAttempt("1.2.3.4", { store })).toBe(false);
    expect(await allowAccessAttempt("5.6.7.8", { store })).toBe(true);
    t = 600_001;
    expect(await allowAccessAttempt("1.2.3.4", { store })).toBe(true);
  });

  it("keeps only a keyed hash of the address in Upstash", async () => {
    const sent: string[] = [];
    const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      sent.push(String(init?.body));
      return Response.json([{ result: "OK" }, { result: 1 }]);
    }) as unknown as typeof fetch;
    const env = { UPSTASH_REDIS_REST_URL: "https://x.upstash.io", UPSTASH_REDIS_REST_TOKEN: "t" };
    expect(await allowAccessAttempt("203.0.113.9", { env, fetchImpl })).toBe(true);
    expect(sent[0]).toContain("onbeat:access:");
    expect(sent[0]).not.toContain("203.0.113.9");
  });
});

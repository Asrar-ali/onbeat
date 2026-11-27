// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guard } from "./guard";
import { checkQuota, memoryStore } from "./quota";
import { accessEntries, accessGateOn, createSession, dailyQuotaKey, hasAccess, matchAccessCode, sessionCodeLabel, SESSION_COOKIE, verifySession } from "./session";
import { usageLogLine } from "./usage-log";

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "test-secret-of-at-least-thirty-two-characters");
  vi.stubEnv("NODE_ENV", "test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("parsing ACCESS_CODES", () => {
  it("reads label:code pairs, trims, lowercases personal codes and puts ACCESS_CODE first as `shared`", () => {
    const env = { ACCESS_CODE: "Shared-Code-9", ACCESS_CODES: " p01:Blue-River-42 , p02:green-hill-77,, " };
    expect(accessEntries(env)).toEqual([
      { label: "shared", norm: "Shared-Code-9", personal: false },
      { label: "p01", norm: "blue-river-42", personal: true },
      { label: "p02", norm: "green-hill-77", personal: true },
    ]);
    expect(accessGateOn(env)).toBe(true);
  });

  it("is open with neither set, and gated by either", () => {
    expect(accessGateOn({})).toBe(false);
    expect(accessGateOn({ ACCESS_CODES: "  ", ACCESS_CODE: "" })).toBe(false);
    expect(accessGateOn({ ACCESS_CODE: "long-enough-1" })).toBe(true);
    expect(accessGateOn({ ACCESS_CODES: "p01:long-enough-1" })).toBe(true);
  });

  it("ignores malformed entries with one console.error that never holds a code", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const env = {
      ACCESS_CODES: "p01:valid-code-01,secret-without-colon,Bad Label:secret-code-aaa,p03:short,p01:another-code-02,p05:valid-code-01,shared:secret-code-bbb,p07:valid-code-07",
    };
    expect(accessEntries(env).map((e) => e.label)).toEqual(["p01", "p07"]);
    accessEntries(env);
    expect(spy).toHaveBeenCalledTimes(1);
    const text = String(spy.mock.calls[0][0]);
    expect(text).toMatch(/entry 2/);
    expect(text).toMatch(/entry 4 \(p03\)/);
    expect(text).not.toMatch(/secret|valid-code|another-code|short/);
  });

  it("rejects labels over 24 characters or in capitals, and a missing label or code", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const env = { ACCESS_CODES: `${"a".repeat(25)}:long-enough-1,P01:long-enough-2,:long-enough-3,p04:,${"a".repeat(24)}:long-enough-5` };
    expect(accessEntries(env).map((e) => e.label)).toEqual(["a".repeat(24)]);
  });

  it("stays locked, not open, when every entry is malformed", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const env = { ACCESS_CODES: "oops" };
    expect(accessGateOn(env)).toBe(true);
    expect(accessEntries(env)).toEqual([]);
    expect(matchAccessCode("oops", env)).toBeNull();
  });
});

describe("matching a typed code", () => {
  const env = { ACCESS_CODE: "Shared-Code-9", ACCESS_CODES: "p01:blue-river-42,p02:green-hill-77" };
  it("finds the label, ignoring case and spaces for personal codes", () => {
    expect(matchAccessCode("  BLUE-river-42 ", env)?.label).toBe("p01");
    expect(matchAccessCode("green-hill-77", env)?.label).toBe("p02");
    expect(matchAccessCode("Shared-Code-9", env)?.label).toBe("shared");
  });
  it("keeps the shared code case-sensitive, and refuses anything else", () => {
    for (const bad of ["shared-code-9", "blue-river-4", "", "p01:blue-river-42", "x".repeat(5000)]) expect(matchAccessCode(bad, env), bad.slice(0, 20)).toBeNull();
  });
});

describe("a personal code's session", () => {
  const env = { ACCESS_CODES: "p01:blue-river-42,p02:green-hill-77" };
  const make = (label: string, code: string) => verifySession(createSession(undefined, undefined, code, label).token)!;

  it("carries its label in the signed cookie and has access while its code stands", () => {
    const s = make("p01", "blue-river-42");
    expect(s.label).toBe("p01");
    expect(sessionCodeLabel(s)).toBe("p01");
    expect(hasAccess(s, env)).toBe(true);
  });

  it("loses access when only its own code is changed or removed", () => {
    const one = make("p01", "blue-river-42");
    const two = make("p02", "green-hill-77");
    const changed = { ACCESS_CODES: "p01:brand-new-code-1,p02:green-hill-77" };
    expect(hasAccess(one, changed)).toBe(false);
    expect(hasAccess(two, changed)).toBe(true);
    const removed = { ACCESS_CODES: "p02:green-hill-77" };
    expect(hasAccess(one, removed)).toBe(false);
    expect(hasAccess(two, removed)).toBe(true);
  });

  it("can't claim another label or the shared code by editing the label", () => {
    const one = make("p01", "blue-river-42");
    expect(hasAccess({ ...one, label: "p02" }, env)).toBe(false);
    expect(hasAccess({ ...one, label: undefined }, { ...env, ACCESS_CODE: "Shared-Code-9" })).toBe(false);
  });

  it("a shared-code session has no label in the cookie, counts as `shared` in the log, and its own id for quotas", () => {
    const both = { ...env, ACCESS_CODE: "Shared-Code-9" };
    const s = verifySession(createSession(undefined, undefined, "Shared-Code-9").token)!;
    expect(s.label).toBeUndefined();
    expect(hasAccess(s, both)).toBe(true);
    expect(sessionCodeLabel(s)).toBe("shared");
    expect(dailyQuotaKey(s)).toBe(s.id);
    expect(hasAccess(s, env)).toBe(false);
  });

  it("is not forgeable: a label added to a signed token is refused", () => {
    const { token } = createSession(undefined, undefined, "blue-river-42");
    const [payload, sig] = token.split(".");
    const forged = `${Buffer.from(`${Buffer.from(payload, "base64url").toString()}.p02`).toString("base64url")}.${sig}`;
    expect(verifySession(forged)).toBeNull();
  });
});

describe("daily caps counted per code", () => {
  it("two sessions with the same label share the cap; another label has its own; minute limits stay per session", async () => {
    const store = memoryStore();
    const env = { DAILY_SUGGEST_CAP: "3", GLOBAL_DAILY_SUGGEST: "0" };
    const a1 = createSession(undefined, undefined, "x", "qa1").session;
    const a2 = createSession(undefined, undefined, "x", "qa1").session;
    const b = createSession(undefined, undefined, "y", "qb1").session;
    const hit = (s: typeof a1) => checkQuota("suggest", s.id, { env, store, dailyKey: dailyQuotaKey(s) });
    expect(await hit(a1)).toBe("ok");
    expect(await hit(a2)).toBe("ok");
    expect(await hit(a1)).toBe("ok");
    expect(await hit(a2)).toBe("daily_cap");
    expect(await hit(b)).toBe("ok");
    // Per-minute: a new session of the same person starts a fresh minute counter.
    const minuteEnv = { DAILY_SUGGEST_CAP: "1000", GLOBAL_DAILY_SUGGEST: "0" };
    const m1 = createSession(undefined, undefined, "x", "qm1").session;
    for (let i = 0; i < 30; i++) await checkQuota("suggest", m1.id, { env: minuteEnv, store, dailyKey: dailyQuotaKey(m1) });
    expect(await checkQuota("suggest", m1.id, { env: minuteEnv, store, dailyKey: dailyQuotaKey(m1) })).toBe("rate_limited");
    const m2 = createSession(undefined, undefined, "x", "qm1").session;
    expect(await checkQuota("suggest", m2.id, { env: minuteEnv, store, dailyKey: dailyQuotaKey(m2) })).toBe("ok");
  });

  it("works with Upstash too: the day key is code:<label>", async () => {
    const keys: string[] = [];
    const fetchImpl = (async (_url: unknown, init: { body: string }) => {
      keys.push(JSON.parse(init.body)[1][1]);
      return new Response(JSON.stringify([{ result: "OK" }, { result: 1 }]));
    }) as unknown as typeof fetch;
    const env = { UPSTASH_REDIS_REST_URL: "https://u.example", UPSTASH_REDIS_REST_TOKEN: "t", GLOBAL_DAILY_SUGGEST: "0" };
    const s = createSession(undefined, undefined, "x", "p07").session;
    await checkQuota("suggest", s.id, { env, fetchImpl, dailyKey: dailyQuotaKey(s) });
    expect(keys).toContain("onbeat:day:suggest:code:p07");
    expect(keys).toContain(`onbeat:min:suggest:${s.id}`);
  });
});

describe("the guard with personal codes", () => {
  const ACCESS_CODES = "p01:blue-river-42,p02:green-hill-77";
  const req = (path: string, token: string) =>
    new Request(`https://onbeat.test${path}`, { method: "POST", headers: { host: "onbeat.test", origin: "https://onbeat.test", cookie: `${SESSION_COOKIE}=${token}` } });

  it("shares the daily cap across sessions of one code and lets another code through", async () => {
    vi.stubEnv("ACCESS_CODES", ACCESS_CODES);
    vi.stubEnv("DAILY_DOCUMENT_CAP", "2");
    vi.stubEnv("GLOBAL_DAILY_DOCUMENT", "0");
    const t1 = createSession(undefined, undefined, "blue-river-42", "p01").token;
    const t2 = createSession(undefined, undefined, "blue-river-42", "p01").token;
    const other = createSession(undefined, undefined, "green-hill-77", "p02").token;
    expect((await guard(req("/api/document", t1))).ok).toBe(true);
    expect((await guard(req("/api/document", t2))).ok).toBe(true);
    const third = await guard(req("/api/document", t1));
    expect(third.ok).toBe(false);
    expect(!third.ok && third.response.status).toBe(429);
    expect((await guard(req("/api/document", other))).ok).toBe(true);
  });

  it("answers 401 access_code to a session whose code was removed, and still serves the others", async () => {
    vi.stubEnv("ACCESS_CODES", "p02:green-hill-77");
    const gone = createSession(undefined, undefined, "blue-river-42", "p01").token;
    const kept = createSession(undefined, undefined, "green-hill-77", "p02").token;
    const res = await guard(req("/api/suggest", gone));
    expect(!res.ok && res.response.status).toBe(401);
    expect(!res.ok && (await res.response.json())).toEqual({ error: "access_code" });
    expect((await guard(req("/api/suggest", kept))).ok).toBe(true);
  });

  describe("usage log", () => {
    it("writes one compact line per capped request, with the label and the route only", async () => {
      vi.stubEnv("ACCESS_CODES", ACCESS_CODES);
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      const token = createSession(undefined, undefined, "blue-river-42", "p01").token;
      for (const route of ["suggest", "keywords", "speak", "agent", "document", "assist", "learn", "notes-from-document", "transcribe"]) {
        await guard(req(`/api/${route}`, token));
      }
      const lines = log.mock.calls.map((c) => c.join(" "));
      expect(lines).toHaveLength(9);
      expect(lines[0]).toBe("[onbeat-usage] code=p01 route=suggest");
      for (const l of lines) expect(l).toMatch(/^\[onbeat-usage\] code=p01 route=[a-z-]+$/);
      expect(usageLogLine("p07", "speak")).toBe("[onbeat-usage] code=p07 route=speak");
    });

    it("logs `shared` for the shared code, and nothing for other routes, with no code, or with USAGE_LOG=0", async () => {
      vi.stubEnv("ACCESS_CODE", "Shared-Code-9");
      vi.stubEnv("ACCESS_CODES", ACCESS_CODES);
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      const shared = createSession(undefined, undefined, "Shared-Code-9").token;
      await guard(req("/api/suggest", shared));
      expect(log.mock.calls.map((c) => c[0])).toEqual(["[onbeat-usage] code=shared route=suggest"]);
      log.mockClear();
      const token = createSession(undefined, undefined, "blue-river-42", "p01").token;
      await guard(req("/api/voices", token));
      await guard(req("/api/speak?warm=1", token));
      expect(log).not.toHaveBeenCalled();
      vi.stubEnv("USAGE_LOG", "0");
      await guard(req("/api/suggest", token));
      expect(log).not.toHaveBeenCalled();
    });

    it("writes nothing when no code is set", async () => {
      const log = vi.spyOn(console, "log").mockImplementation(() => {});
      await guard(req("/api/suggest", createSession().token));
      expect(log).not.toHaveBeenCalled();
    });
  });
});

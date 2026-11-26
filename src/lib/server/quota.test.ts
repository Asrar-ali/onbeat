// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { chargeAgentStep, checkQuota, dailyCap, MINUTE_LIMITS, memoryStore, quotaRoute } from "./quota";

const UPSTASH = { UPSTASH_REDIS_REST_URL: "https://eu1-example-1234.upstash.io/", UPSTASH_REDIS_REST_TOKEN: "upstash-token" };

let n = 0;
const fresh = () => `session-${++n}-${Math.random().toString(36).slice(2)}`;

afterEach(() => {
  vi.restoreAllMocks();
});

/** A stand-in for Upstash's /pipeline endpoint that counts INCRs per key. */
function fakeUpstash() {
  const counts = new Map<string, number>();
  const calls: { url: string; init: RequestInit; commands: string[][] }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const commands = JSON.parse(String(init?.body)) as string[][];
    calls.push({ url: String(url), init: init!, commands });
    return Response.json(
      commands.map(([cmd, key]) => {
        if (cmd === "INCR") {
          counts.set(key, (counts.get(key) ?? 0) + 1);
          return { result: counts.get(key) };
        }
        return { result: counts.has(key) ? null : "OK" };
      }),
    );
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, counts, calls };
}

describe("checkQuota", () => {
  it("uses Upstash REST when env is set (fetch mocked)", async () => {
    const up = fakeUpstash();
    const id = fresh();
    expect(await checkQuota("suggest", id, { env: UPSTASH, fetchImpl: up.fetchImpl })).toBe("ok");

    // One round trip per counter (minute, session day, deployment day), sent to the REST pipeline with the token.
    expect(up.calls).toHaveLength(3);
    for (const call of up.calls) {
      expect(call.url).toBe("https://eu1-example-1234.upstash.io/pipeline");
      expect(call.init.method).toBe("POST");
      expect(new Headers(call.init.headers).get("authorization")).toBe("Bearer upstash-token");
    }
    const keys = up.calls.flatMap((c) => c.commands.filter(([cmd]) => cmd === "INCR").map(([, key]) => key));
    expect(keys.some((k) => k.includes("min") && k.includes("suggest") && k.includes(id))).toBe(true);
    expect(keys.some((k) => k.includes("day") && k.includes("suggest") && k.includes(id))).toBe(true);
    // Each counter starts with an expiry so the keys clean themselves up.
    const sets = up.calls.flatMap((c) => c.commands.filter(([cmd]) => cmd === "SET"));
    expect(sets.map((s) => s[3] + s[4])).toEqual(expect.arrayContaining(["EX60", "EX86400"]));
    // Counts live in Upstash: the same id sees the same count from a second call.
    expect(await checkQuota("suggest", id, { env: UPSTASH, fetchImpl: up.fetchImpl })).toBe("ok");
    expect([...up.counts.values()].sort()).toEqual([2, 2, 2]);
  });

  it("answers from the Upstash counts: per-minute and daily limits", async () => {
    const up = fakeUpstash();
    const env = { ...UPSTASH, DAILY_SUGGEST_CAP: "5" };
    const id = fresh();
    for (let i = 0; i < 5; i++) expect(await checkQuota("suggest", id, { env, fetchImpl: up.fetchImpl })).toBe("ok");
    expect(await checkQuota("suggest", id, { env, fetchImpl: up.fetchImpl })).toBe("daily_cap");
    // Raise the daily cap and the per-minute limit (30) answers instead.
    const id2 = fresh();
    for (let i = 0; i < 30; i++) expect(await checkQuota("suggest", id2, { env: UPSTASH, fetchImpl: up.fetchImpl })).toBe("ok");
    expect(await checkQuota("suggest", id2, { env: UPSTASH, fetchImpl: up.fetchImpl })).toBe("rate_limited");
  });

  it("keeps counting in memory when Upstash fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const down = vi.fn(async () => new Response("nope", { status: 500 })) as unknown as typeof fetch;
    const id = fresh();
    const env = { ...UPSTASH, DAILY_SPEAK_CAP: "2" };
    expect(await checkQuota("speak", id, { env, fetchImpl: down })).toBe("ok");
    expect(await checkQuota("speak", id, { env, fetchImpl: down })).toBe("ok");
    expect(await checkQuota("speak", id, { env, fetchImpl: down })).toBe("daily_cap");
    const broken = vi.fn(async () => Promise.reject(new TypeError("fetch failed"))) as unknown as typeof fetch;
    expect(await checkQuota("speak", fresh(), { env, fetchImpl: broken })).toBe("ok");
    expect(warn.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it("falls back to memory otherwise", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const id = fresh();
    for (let i = 0; i < 30; i++) expect(await checkQuota("suggest", id, { env: {}, fetchImpl })).toBe("ok");
    expect(await checkQuota("suggest", id, { env: {}, fetchImpl })).toBe("rate_limited");
    // Another session is counted on its own.
    expect(await checkQuota("suggest", fresh(), { env: {}, fetchImpl })).toBe("ok");
    expect(fetchImpl).not.toHaveBeenCalled();
    // Only one of the two variables is not enough.
    expect(await checkQuota("suggest", fresh(), { env: { UPSTASH_REDIS_REST_URL: UPSTASH.UPSTASH_REDIS_REST_URL }, fetchImpl })).toBe("ok");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("counts a minute and a day separately in memory", async () => {
    let t = 1_000_000;
    const store = memoryStore(() => t);
    const id = fresh();
    const env = { DAILY_SPEAK_CAP: "100" };
    for (let i = 0; i < 90; i++) expect(await checkQuota("speak", id, { env, store })).toBe("ok");
    expect(await checkQuota("speak", id, { env, store })).toBe("rate_limited");
    t += 61_000;
    expect(await checkQuota("speak", id, { env, store })).toBe("ok");
    // 92 calls so far (the refused one counts too); the daily count survives the minute turning over.
    for (let i = 0; i < 8; i++) await checkQuota("speak", id, { env, store });
    expect(await checkQuota("speak", id, { env, store })).toBe("daily_cap");
    t += 86_400_000;
    expect(await checkQuota("speak", id, { env, store })).toBe("ok");
  });

  it("limits routes with no daily cap by the minute only", async () => {
    const id = fresh();
    for (let i = 0; i < 10; i++) expect(await checkQuota("warm", id, { env: {} })).toBe("ok");
    expect(await checkQuota("warm", id, { env: {} })).toBe("rate_limited");
  });

  it("does not count a voice wake-up against the daily speak cap", async () => {
    const id = fresh();
    const env = { DAILY_SPEAK_CAP: "1" };
    for (let i = 0; i < 10; i++) expect(await checkQuota("speak-warm", id, { env })).toBe("ok");
    expect(await checkQuota("speak-warm", id, { env })).toBe("rate_limited");
    expect(await checkQuota("speak", id, { env })).toBe("ok");
  });
});

describe("dailyCap", () => {
  it("defaults to 1500 suggestions and 600 spoken lines a day", () => {
    expect(dailyCap("suggest", {})).toBe(1500);
    expect(dailyCap("speak", {})).toBe(600);
    expect(dailyCap("warm", {})).toBeNull();
  });

  it("has a daily default and an env override for every model route", () => {
    const table = [
      ["keywords", 600, "DAILY_KEYWORDS_CAP"],
      ["document", 60, "DAILY_DOCUMENT_CAP"],
      ["assist", 100, "DAILY_ASSIST_CAP"],
      ["learn", 100, "DAILY_LEARN_CAP"],
      ["notes-from-document", 30, "DAILY_NOTES_CAP"],
      ["transcribe", 2000, "DAILY_TRANSCRIBE_CAP"],
    ] as const;
    for (const [route, def, name] of table) {
      expect(dailyCap(route, {})).toBe(def);
      expect(dailyCap(route, { [name]: "7" })).toBe(7);
      expect(dailyCap(route, { [name]: "0" })).toBe(def);
    }
  });

  it("refuses the call after the cap with daily_cap for each newly capped route", async () => {
    for (const [route, name] of [
      ["keywords", "DAILY_KEYWORDS_CAP"],
      ["document", "DAILY_DOCUMENT_CAP"],
      ["assist", "DAILY_ASSIST_CAP"],
      ["learn", "DAILY_LEARN_CAP"],
      ["notes-from-document", "DAILY_NOTES_CAP"],
      ["transcribe", "DAILY_TRANSCRIBE_CAP"],
    ] as const) {
      let now = 0;
      const store = memoryStore(() => now);
      const env = { [name]: "2" };
      const out: string[] = [];
      for (let i = 0; i < 3; i++, now += 61_000) out.push(await checkQuota(route, "s", { env, store }));
      expect(out).toEqual(["ok", "ok", "daily_cap"]);
    }
  });

  it("reads DAILY_SUGGEST_CAP and DAILY_SPEAK_CAP, ignoring values that are not positive whole numbers", () => {
    expect(dailyCap("suggest", { DAILY_SUGGEST_CAP: "40" })).toBe(40);
    expect(dailyCap("speak", { DAILY_SPEAK_CAP: "7" })).toBe(7);
    for (const bad of ["", "0", "-3", "abc", "2.5"]) expect(dailyCap("suggest", { DAILY_SUGGEST_CAP: bad })).toBe(1500);
  });
});

describe("feedback quota", () => {
  it("is 5 a day per session (DAILY_FEEDBACK_CAP can change it) and 5 a minute", () => {
    expect(dailyCap("feedback", {})).toBe(5);
    expect(dailyCap("feedback", { DAILY_FEEDBACK_CAP: "2" })).toBe(2);
    expect(dailyCap("feedback", { DAILY_FEEDBACK_CAP: "0" })).toBe(5);
    expect(MINUTE_LIMITS.feedback).toBe(5);
  });

  it("refuses the sixth in a day with daily_cap", async () => {
    let now = 0;
    const store = memoryStore(() => now);
    const results: string[] = [];
    // A minute apart, so it is the day's cap that stops the sixth, not the minute's.
    for (let i = 0; i < 6; i++, now += 61_000) results.push(await checkQuota("feedback", "session-1", { env: {}, store }));
    expect(results).toEqual(["ok", "ok", "ok", "ok", "ok", "daily_cap"]);
    // Another session has its own allowance.
    expect(await checkQuota("feedback", "session-2", { env: {}, store })).toBe("ok");
  });
});

describe("quotaRoute", () => {
  it("names the route a path is limited as", () => {
    expect(quotaRoute(new URL("/api/feedback", "http://localhost"))).toBe("feedback");
    const route = (path: string) => quotaRoute(new URL(path, "http://localhost"));
    expect(route("/api/suggest")).toBe("suggest");
    expect(route("/api/speak")).toBe("speak");
    expect(route("/api/speak?warm=1")).toBe("speak-warm");
    expect(route("/api/notes-from-document")).toBe("notes-from-document");
    expect(route("/api/warm")).toBe("warm");
    expect(route("/api/keywords")).toBe("keywords");
    expect(route("/api/unknown")).toBeNull();
  });

  it("charges only captions (POST) to the transcribe cap: asking which service is in use (GET) is its own free route", () => {
    const url = new URL("/api/transcribe", "http://localhost");
    expect(quotaRoute(url, "POST")).toBe("transcribe");
    expect(quotaRoute(url)).toBe("transcribe");
    expect(quotaRoute(url, "GET")).toBe("captions-info");
    expect(MINUTE_LIMITS["captions-info"]).toBe(10);
    expect(dailyCap("captions-info")).toBeNull();
  });
});

describe("quotaRoute: the partner view", () => {
  const route = (path: string) => quotaRoute(new URL(path, "http://localhost"));

  it("knows the person's endpoint and the other person's, which is limited per room", () => {
    expect(route("/api/partner")).toBe("partner");
    expect(route("/api/partner?code=ABC234&token=x")).toBe("partner");
    expect(route("/api/partner/ABC234")).toBe("partner-room");
    expect(route("/api/partner/ABC234?k=secret")).toBe("partner-room");
    expect(route("/api/%70artner/ABC234")).toBe("partner-room");
  });

  it("knows nothing else under it", () => {
    for (const path of ["/api/partner/", "/api/partner/abc234", "/api/partner/ABC23", "/api/partner/ABC2345", "/api/partner/ABC234/more", "/api/partners"]) expect(route(path), path).toBeNull();
  });

  it("allows 60 a minute for each room, and 120 for each address", () => {
    expect(MINUTE_LIMITS["partner-room"]).toBe(60);
    expect(MINUTE_LIMITS["partner-ip"]).toBe(120);
    expect(MINUTE_LIMITS.partner).toBeGreaterThan(60);
  });

  it("limits error reports to 20 a minute, and counts the public health page per address", () => {
    expect(route("/api/report")).toBe("report");
    expect(route("/api/health")).toBe("health");
    expect(MINUTE_LIMITS.report).toBe(20);
    expect(MINUTE_LIMITS.health).toBe(60);
  });
});

describe("agent steps and the quota store being down (final review)", () => {
  const down = vi.fn(async () => new Response("nope", { status: 500 })) as unknown as typeof fetch;

  it("counts the agent's day per model step, 300 a day by default", async () => {
    expect(dailyCap("agent", {})).toBe(300);
    const id = fresh();
    const env = { DAILY_AGENT_CAP: "3" };
    for (let i = 0; i < 3; i++) expect(await chargeAgentStep(id, { env })).toBe("ok");
    expect(await chargeAgentStep(id, { env })).toBe("daily_cap");
    // A step and a turn spend from the same day.
    const other = fresh();
    expect(await checkQuota("agent", other, { env })).toBe("ok");
    expect(await chargeAgentStep(other, { env })).toBe("ok");
    expect(await chargeAgentStep(other, { env })).toBe("ok");
    expect(await chargeAgentStep(other, { env })).toBe("daily_cap");
  });

  it("caps the voice wake-up at 50 a day, DAILY_SPEAK_WARM_CAP to change it", async () => {
    expect(dailyCap("speak-warm", {})).toBe(50);
    expect(dailyCap("speak-warm", { DAILY_SPEAK_WARM_CAP: "7" })).toBe(7);
    const id = fresh();
    const env = { DAILY_SPEAK_WARM_CAP: "2" };
    // Spread over minutes: the per-minute limit is 10, so use a store with its own clock.
    let t = 0;
    const store = memoryStore(() => t);
    expect(await checkQuota("speak-warm", id, { env, store })).toBe("ok");
    t += 61_000;
    expect(await checkQuota("speak-warm", id, { env, store })).toBe("ok");
    t += 61_000;
    expect(await checkQuota("speak-warm", id, { env, store })).toBe("daily_cap");
  });

  it("fails closed for the costly routes when Upstash errors, and says so", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const route of ["agent", "document", "assist", "learn", "notes-from-document"] as const) {
      expect(await checkQuota(route, fresh(), { env: UPSTASH, fetchImpl: down }), route).toBe("unavailable");
    }
    expect(await chargeAgentStep(fresh(), { env: UPSTASH, fetchImpl: down })).toBe("unavailable");
  });

  it("keeps talking when Upstash errors: suggest, speak and transcribe count in this instance", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const route of ["suggest", "speak", "transcribe"] as const) {
      expect(await checkQuota(route, fresh(), { env: UPSTASH, fetchImpl: down }), route).toBe("ok");
    }
  });
});

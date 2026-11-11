// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { chargeAgentStep, checkQuota, globalDailyCap, globalGroup, memoryStore, quotaRoute, type GlobalGroup } from "./quota";

const UPSTASH = { UPSTASH_REDIS_REST_URL: "https://eu1-example-1234.upstash.io/", UPSTASH_REDIS_REST_TOKEN: "upstash-token" };
const ENV_NAME: Record<GlobalGroup, string> = {
  suggest: "GLOBAL_DAILY_SUGGEST",
  speak: "GLOBAL_DAILY_SPEAK",
  agent: "GLOBAL_DAILY_AGENT_STEPS",
  document: "GLOBAL_DAILY_DOCUMENT",
  transcribe: "GLOBAL_DAILY_TRANSCRIBE",
  other: "GLOBAL_DAILY_OTHER",
};

let n = 0;
const fresh = () => `session-${++n}-${Math.random().toString(36).slice(2)}`;

afterEach(() => {
  vi.restoreAllMocks();
});

function fakeUpstash() {
  const counts = new Map<string, number>();
  const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const commands = JSON.parse(String(init?.body)) as string[][];
    return Response.json(
      commands.map(([cmd, key]) => {
        if (cmd === "INCR") {
          counts.set(key, (counts.get(key) ?? 0) + 1);
          return { result: counts.get(key) };
        }
        return { result: counts.has(key) ? null : "OK" };
      }),
    );
  }) as unknown as typeof fetch;
  return { counts, fetchImpl };
}

describe("the deployment-wide daily budget", () => {
  it("groups the paid routes: suggest, speak, agent, document, transcribe, and the rest together", () => {
    expect(globalGroup("suggest")).toBe("suggest");
    expect(globalGroup("speak")).toBe("speak");
    expect(globalGroup("agent")).toBe("agent");
    expect(globalGroup("document")).toBe("document");
    expect(globalGroup("transcribe")).toBe("transcribe");
    for (const r of ["keywords", "assist", "learn", "notes-from-document"] as const) expect(globalGroup(r), r).toBe("other");
    for (const r of ["voices", "warm", "speak-warm", "partner", "partner-room", "partner-ip", "feedback", "report", "health", "access"] as const) expect(globalGroup(r), r).toBeNull();
    expect(globalGroup(quotaRoute(new URL("http://localhost/api/speak?warm=1"))!)).toBeNull();
  });

  it("defaults to about 20 sessions' worth, 0 means no limit, junk means the default", () => {
    expect(globalDailyCap("suggest", {})).toBe(30_000);
    expect(globalDailyCap("speak", {})).toBe(12_000);
    expect(globalDailyCap("agent", {})).toBe(6_000);
    expect(globalDailyCap("document", {})).toBe(1_200);
    expect(globalDailyCap("transcribe", {})).toBe(40_000);
    expect(globalDailyCap("other", {})).toBe(16_000);
    for (const g of Object.keys(ENV_NAME) as GlobalGroup[]) {
      expect(globalDailyCap(g, { [ENV_NAME[g]]: "5" }), g).toBe(5);
      expect(globalDailyCap(g, { [ENV_NAME[g]]: "0" }), g).toBeNull();
      for (const bad of ["", "-3", "abc", "2.5"]) expect(globalDailyCap(g, { [ENV_NAME[g]]: bad }), `${g} ${bad}`).toBe(globalDailyCap(g, {}));
    }
  });

  it("refuses every session with daily_cap once the day's total is reached", async () => {
    const store = memoryStore(() => 0);
    const env = { GLOBAL_DAILY_SUGGEST: "3" };
    expect(await checkQuota("suggest", "a", { env, store })).toBe("ok");
    expect(await checkQuota("suggest", "b", { env, store })).toBe("ok");
    expect(await checkQuota("suggest", "c", { env, store })).toBe("ok");
    expect(await checkQuota("suggest", "d", { env, store })).toBe("daily_cap");
    expect(await checkQuota("suggest", "a", { env, store })).toBe("daily_cap");
    expect(await checkQuota("speak", "a", { env, store })).toBe("ok");
  });

  it("starts again when the UTC day rolls over", async () => {
    let now = Date.UTC(2026, 10, 11, 23, 0, 0);
    const store = memoryStore(() => now);
    const env = { GLOBAL_DAILY_SUGGEST: "1" };
    expect(await checkQuota("suggest", "a", { env, store, now: () => now })).toBe("ok");
    expect(await checkQuota("suggest", "b", { env, store, now: () => now })).toBe("daily_cap");
    now = Date.UTC(2026, 10, 12, 0, 0, 1);
    expect(await checkQuota("suggest", "b", { env, store, now: () => now })).toBe("ok");
  });

  it("0 means no global limit, and nothing is counted", async () => {
    const store = memoryStore(() => 0);
    const keys: string[] = [];
    const spy = { incr: (k: string, t: number) => (keys.push(k), store.incr(k, t)) };
    const env = { GLOBAL_DAILY_SUGGEST: "0" };
    for (let i = 0; i < 5; i++) expect(await checkQuota("suggest", `s${i}`, { env, store: spy })).toBe("ok");
    expect(keys.some((k) => k.includes("gday"))).toBe(false);
  });

  it("does not count requests the session refused (session cap or minute limit)", async () => {
    let now = 0;
    const store = memoryStore(() => now);
    const env = { DAILY_SUGGEST_CAP: "1", GLOBAL_DAILY_SUGGEST: "3" };
    expect(await checkQuota("suggest", "a", { env, store })).toBe("ok");
    now += 61_000;
    expect(await checkQuota("suggest", "a", { env, store })).toBe("daily_cap");
    now += 61_000;
    expect(await checkQuota("suggest", "a", { env, store })).toBe("daily_cap");
    // Only one of the 3 was spent.
    expect(await checkQuota("suggest", "b", { env, store })).toBe("ok");
    expect(await checkQuota("suggest", "c", { env, store })).toBe("ok");
    expect(await checkQuota("suggest", "d", { env, store })).toBe("daily_cap");

    const store2 = memoryStore(() => 0);
    const out: string[] = [];
    for (let i = 0; i < 32; i++) out.push(await checkQuota("suggest", "m", { env: { GLOBAL_DAILY_SUGGEST: "100" }, store: store2, now: () => 0 }));
    expect(out.filter((r) => r === "ok")).toHaveLength(30);
    // 30 spent: the next probe is the 31st.
    expect(await store2.incr(`onbeat:gday:suggest:${new Date(0).toISOString().slice(0, 10)}`, 60)).toBe(31);
  });

  it("charges the agent per model step, once for the request and once for each later step", async () => {
    const store = memoryStore(() => 0);
    const env = { GLOBAL_DAILY_AGENT_STEPS: "4" };
    expect(await checkQuota("agent", "a", { env, store })).toBe("ok");
    expect(await chargeAgentStep("a", { env, store })).toBe("ok");
    expect(await chargeAgentStep("b", { env, store })).toBe("ok");
    expect(await chargeAgentStep("b", { env, store })).toBe("ok");
    expect(await chargeAgentStep("c", { env, store })).toBe("daily_cap");
    expect(await checkQuota("agent", "d", { env, store })).toBe("daily_cap");
  });

  it("a step the session cap refuses does not spend the global budget", async () => {
    const store = memoryStore(() => 0);
    const env = { DAILY_AGENT_CAP: "1", GLOBAL_DAILY_AGENT_STEPS: "2" };
    expect(await checkQuota("agent", "a", { env, store })).toBe("ok");
    expect(await chargeAgentStep("a", { env, store })).toBe("daily_cap");
    expect(await chargeAgentStep("a", { env, store })).toBe("daily_cap");
    expect(await checkQuota("agent", "b", { env, store })).toBe("ok");
    expect(await checkQuota("agent", "c", { env, store })).toBe("daily_cap");
  });

  it("is kept in Upstash when configured, and the costly groups fail closed when it is down", async () => {
    const up = fakeUpstash();
    const env = { ...UPSTASH, GLOBAL_DAILY_SUGGEST: "1" };
    expect(await checkQuota("suggest", fresh(), { env, fetchImpl: up.fetchImpl })).toBe("ok");
    expect(await checkQuota("suggest", fresh(), { env, fetchImpl: up.fetchImpl })).toBe("daily_cap");
    expect([...up.counts.keys()].some((k) => k.startsWith("onbeat:gday:suggest:"))).toBe(true);
    const down = vi.fn(async () => new Response("nope", { status: 500 })) as unknown as typeof fetch;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await checkQuota("agent", fresh(), { env: UPSTASH, fetchImpl: down })).toBe("unavailable");
    expect(await chargeAgentStep(fresh(), { env: UPSTASH, fetchImpl: down })).toBe("unavailable");
  });
});

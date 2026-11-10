// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readEvents } from "@/harness/agent/events";
import type { AgentEvent, AgentTurnRequest } from "@/harness/agent/types";
import { guard } from "@/lib/server/guard";
import { dailyCap, quotaRoute } from "@/lib/server/quota";
import { createSession, SESSION_COOKIE } from "@/lib/server/session";

const turn = vi.fn();
vi.mock("@/harness/agent/runtime", () => ({ runAgentTurn: (...args: unknown[]) => turn(...args) }));

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "test-secret-of-at-least-thirty-two-characters");
  vi.stubEnv("NODE_ENV", "test");
  turn.mockReset();
  turn.mockImplementation(async function* () {
    yield { t: "text", delta: "Hello." } satisfies AgentEvent;
    yield { t: "stop", reason: "done" } satisfies AgentEvent;
  });
});
afterEach(() => vi.unstubAllEnvs());

const body: AgentTurnRequest = {
  sessionId: "chat-0123456789",
  messages: [{ role: "user", content: "Help me prepare for my physio appointment tomorrow" }],
  approvals: [],
  clientResults: [],
  ability: { summary: "Capacity: full. No limits declared.", mode: "full", lowEnergy: false },
  notes: [],
  policy: { read: "auto", draft: "auto", local: "ask" },
};

let ip = 0;
async function post(data: unknown, opts: { cookie?: string | null; headers?: Record<string, string> } = {}) {
  const { POST } = await import("./route");
  const cookie = opts.cookie === undefined ? `${SESSION_COOKIE}=${createSession(Date.now(), "session-id-0000000001").token}` : opts.cookie;
  const headers: Record<string, string> = { "content-type": "application/json", host: "localhost", origin: "http://localhost", "x-forwarded-for": `10.6.0.${++ip}`, ...opts.headers };
  if (cookie) headers.cookie = cookie;
  return POST(new Request("http://localhost/api/agent", { method: "POST", headers, body: typeof data === "string" ? data : JSON.stringify(data) }));
}

describe("POST /api/agent", () => {
  it("streams the turn's events as NDJSON", async () => {
    const res = await post(body);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/x-ndjson; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const events: AgentEvent[] = [];
    for await (const e of readEvents(res.body!)) events.push(e);
    expect(events).toEqual([
      { t: "text", delta: "Hello." },
      { t: "stop", reason: "done" },
    ]);
  });

  it("binds the turn to the cookie's session, not just the id the page sends", async () => {
    await post(body);
    expect(turn.mock.calls[0][0].sessionId).toBe("session-id-0000000001:chat-0123456789");
  });

  it("requires the session cookie", async () => {
    expect((await post(body, { cookie: null })).status).toBe(401);
    expect((await post(body, { cookie: `${SESSION_COOKIE}=forged.token` })).status).toBe(401);
    expect(turn).not.toHaveBeenCalled();
  });

  it("refuses another site, a body over 64 KB, too many messages and a bad body without running a turn", async () => {
    expect((await post(body, { headers: { origin: "https://evil.test" } })).status).toBe(403);
    const big = { ...body, messages: [{ role: "user", content: "x".repeat(15_000) }, ...Array(4).fill({ role: "assistant", content: "y".repeat(15_000) })] };
    expect((await post(big)).status).toBe(413);
    expect((await post(body, { headers: { "content-length": String(70_000) } })).status).toBe(413);
    expect((await post({ ...body, messages: Array(41).fill(body.messages[0]) })).status).toBe(400);
    expect((await post({ ...body, notes: Array(21).fill({ id: "n", kind: "about-me", text: "x" }) })).status).toBe(400);
    expect((await post({ ...body, policy: { read: "auto", draft: "auto", local: "auto", external: "auto" } })).status).toBe(200);
    expect((await post("{nope")).status).toBe(400);
    expect((await post({ ...body, messages: [] })).status).toBe(400);
    expect(turn).toHaveBeenCalledTimes(1);
  });

  it("cuts a single message over 16,000 characters instead of refusing it", async () => {
    const res = await post({ ...body, messages: [{ role: "user", content: "x".repeat(20_000) }] });
    expect(res.status).toBe(200);
    expect(turn.mock.calls[0][0].messages[0].content).toBe(`${"x".repeat(16_000)}\n[…cut: the rest was too long]`);
  });

  it("keeps a cut tool record readable", async () => {
    const content = JSON.stringify({ tool: "notes.search", args: { query: "x" }, ok: true, result: ["y".repeat(20_000)] });
    await post({ ...body, messages: [body.messages[0], { role: "tool", toolCallId: "c1", content }] });
    expect(JSON.parse(turn.mock.calls[0][0].messages[1].content)).toEqual({ tool: "notes.search", args: { query: "x" }, ok: true, result: "[…cut: the rest was too long]" });
  });

  it("passes the request's abort signal to the turn", async () => {
    await post(body);
    expect(turn.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});

describe("/api/agent behind the guard", () => {
  const req = (cookie: string) =>
    new Request("https://onbeat.test/api/agent", { method: "POST", headers: { host: "onbeat.test", origin: "https://onbeat.test", cookie } });

  it("has the agent quota: 300 model steps a day by default, DAILY_AGENT_CAP to change it", () => {
    expect(quotaRoute(new URL("http://localhost/api/agent"))).toBe("agent");
    expect(dailyCap("agent", {})).toBe(300);
    expect(dailyCap("agent", { DAILY_AGENT_CAP: "5" })).toBe(5);
  });

  it("counts turns against the session's daily cap", async () => {
    vi.stubEnv("DAILY_AGENT_CAP", "2");
    const cookie = `${SESSION_COOKIE}=${createSession().token}`;
    expect((await guard(req(cookie))).ok).toBe(true);
    expect((await guard(req(cookie))).ok).toBe(true);
    const third = await guard(req(cookie));
    expect(third.ok).toBe(false);
    if (!third.ok) expect(await third.response.json()).toEqual({ error: "daily_cap" });
  });

  it("hands the turn a step charge on the cookie's session, which spends the same day as the guard", async () => {
    vi.stubEnv("DAILY_AGENT_CAP", "2");
    await post(body);
    const charge = turn.mock.calls[0][1].chargeStep as () => Promise<boolean>;
    // The guard counted nothing here (post() skips it), so two steps fit and the third does not.
    expect([await charge(), await charge(), await charge()]).toEqual([true, true, false]);
  });

  it("is switched off by AGENT_DISABLED", async () => {
    vi.stubEnv("AGENT_DISABLED", "1");
    const r = await guard(req(`${SESSION_COOKIE}=${createSession().token}`));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.response.status).toBe(503);
      expect(await r.response.json()).toEqual({ error: "paused" });
    }
  });

  it("is given 60 seconds by the platform, more than the browser waits", async () => {
    const { maxDuration, TURN_DEADLINE_MS } = await import("./route");
    expect(maxDuration).toBe(60);
    expect(TURN_DEADLINE_MS).toBeGreaterThan(45_000);
    expect(TURN_DEADLINE_MS).toBeLessThan(maxDuration * 1000);
  });
});

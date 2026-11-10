import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { AgentEvent, AgentTurnRequest } from "../../src/harness/agent/types";

/**
 * /api/agent end to end, through the proxy, with the scripted model. AGENT_MOCK only works outside a
 * production build, so this file starts its own development server (next dev writes to .next/dev,
 * beside the production build the other tests use) on E2E_PORT + 100.
 */
const port = Number(process.env.E2E_PORT ?? 3100) + 100;
const base = `http://localhost:${port}`;
let server: ChildProcess | null = null;

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

test.beforeAll(async () => {
  test.setTimeout(300_000);
  server = spawn(`npx next dev -p ${port}`, {
    shell: true,
    stdio: "ignore",
    env: { ...process.env, NODE_ENV: "development", AGENT_MOCK: "1", SESSION_SECRET: "end-to-end-tests-only-not-a-secret-0123456789" },
  });
  const until = Date.now() + 240_000;
  for (;;) {
    try {
      const res = await fetch(`${base}/api/agent`, { method: "POST" });
      // The proxy answers (401 without a cookie) once the server is up.
      if (res.status > 0) break;
    } catch {}
    if (Date.now() > until) throw new Error("The development server did not start");
    await new Promise((r) => setTimeout(r, 1000));
  }
});

test.afterAll(() => {
  if (!server?.pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(server.pid), "/T", "/F"]);
  else server.kill("SIGTERM");
});

/** A session cookie, the way a visitor gets one: by opening a page (any page). */
async function withCookie(page: Page): Promise<APIRequestContext> {
  await page.goto(`${base}/agent-e2e-cookie`, { timeout: 180_000 });
  return page.request;
}

const turn = (over: Partial<AgentTurnRequest> = {}): AgentTurnRequest => ({
  sessionId: "e2e-conversation-1",
  messages: [{ role: "user", content: "hello" }],
  approvals: [],
  clientResults: [],
  ability: { summary: "Capacity: full. No limits declared.", mode: "full", lowEnergy: false },
  notes: [],
  policy: { read: "auto", draft: "auto", local: "ask" },
  ...over,
});

async function post(api: APIRequestContext, body: AgentTurnRequest): Promise<{ status: number; type: string | undefined; events: AgentEvent[] }> {
  const res = await api.post(`${base}/api/agent`, { data: body, headers: { origin: base }, timeout: 180_000 });
  const text = await res.text();
  const events = res.ok()
    ? text
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l) as AgentEvent)
    : [];
  return { status: res.status(), type: res.headers()["content-type"], events };
}

test("refuses a request without the session cookie", async ({ playwright }) => {
  const api = await playwright.request.newContext();
  const res = await api.post(`${base}/api/agent`, { data: turn(), headers: { origin: base } });
  expect(res.status()).toBe(401);
  await api.dispose();
});

test("streams a plain answer as NDJSON", async ({ page }) => {
  const api = await withCookie(page);
  const { status, type, events } = await post(api, turn());
  expect(status).toBe(200);
  expect(type).toBe("application/x-ndjson; charset=utf-8");
  expect(events.flatMap((e) => (e.t === "text" ? [e.delta] : [])).join("")).toBe("You said: hello");
  expect(events.at(-1)).toEqual({ t: "stop", reason: "done" });
});

test("hands notes.search to the browser", async ({ page }) => {
  const api = await withCookie(page);
  const { events } = await post(api, turn({ messages: [{ role: "user", content: "/search physio" }] }));
  expect(events[0]).toMatchObject({ t: "client_tool", tool: "notes.search", args: { query: "physio" } });
  expect(events.at(-1)).toEqual({ t: "stop", reason: "client_tool", steps: 1 });
});

test("shares only after approval, once, and gives a receipt with the handoff", async ({ page }) => {
  const api = await withCookie(page);
  const first = turn({ messages: [{ role: "user", content: "/share Can I walk further?" }] });
  const asked = await post(api, first);
  const ask = asked.events.find((e) => e.t === "needs_approval");
  if (ask?.t !== "needs_approval") throw new Error("expected an approval card");
  expect(ask.action).toMatchObject({ tool: "handoff.share", tier: "external", args: { kind: "share", title: "Message", text: "/share Can I walk further? Can I walk further?" } });
  expect(asked.events.some((e) => e.t === "receipt" || e.t === "tool_result")).toBe(false);
  expect(asked.events.at(-1)).toEqual({ t: "stop", reason: "needs_approval", steps: 1 });

  const approved = turn({
    messages: [...first.messages, { role: "tool", toolCallId: ask.action.id, content: JSON.stringify({ tool: ask.action.tool, args: ask.action.args }) }],
    approvals: [{ actionId: ask.action.id, token: ask.token, kept: [{ i: 0 }] }],
  });
  const ran = await post(api, approved);
  expect(ran.events.find((e) => e.t === "receipt")).toMatchObject({ tool: "handoff.share", handoff: { kind: "share", text: "/share Can I walk further?" } });
  expect(ran.events.flatMap((e) => (e.t === "text" ? [e.delta] : [])).join("")).toBe("Done: handoff_share.");
  expect(ran.events.at(-1)).toEqual({ t: "stop", reason: "done" });

  // The same yes again is refused, and nothing is handed off.
  const again = await post(api, approved);
  expect(again.events[0]).toMatchObject({ t: "tool_result", ok: false });
  expect(again.events.some((e) => e.t === "receipt")).toBe(false);

  // A yes for different words is refused too.
  const changed = await post(api, {
    ...approved,
    messages: [...first.messages, { role: "tool", toolCallId: ask.action.id, content: JSON.stringify({ tool: ask.action.tool, args: { ...(ask.action.args as object), text: "Something else" } }) }],
  });
  expect(changed.events[0]).toMatchObject({ t: "tool_result", ok: false });
  expect(changed.events.some((e) => e.t === "receipt")).toBe(false);
});

test("a yes from another browser session does not work", async ({ page, browser }) => {
  const api = await withCookie(page);
  const first = turn({ messages: [{ role: "user", content: "/share Running late" }] });
  const ask = (await post(api, first)).events.find((e) => e.t === "needs_approval");
  if (ask?.t !== "needs_approval") throw new Error("expected an approval card");

  const other = await browser.newContext();
  const otherApi = await withCookie(await other.newPage());
  const stolen = await post(otherApi, {
    ...first,
    messages: [...first.messages, { role: "tool", toolCallId: ask.action.id, content: JSON.stringify({ tool: ask.action.tool, args: ask.action.args }) }],
    approvals: [{ actionId: ask.action.id, token: ask.token, kept: [{ i: 0 }] }],
  });
  expect(stolen.events[0]).toMatchObject({ t: "tool_result", ok: false });
  expect(stolen.events.some((e) => e.t === "receipt")).toBe(false);
  await other.close();
});

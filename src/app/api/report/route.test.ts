// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `after` only works inside a request; here it just remembers the work so a test can run it, or not.
const afterWork: (() => unknown)[] = [];
vi.mock("next/server", () => ({ after: (work: () => unknown) => void afterWork.push(work) }));
const runAfter = async () => {
  for (const work of afterWork.splice(0)) await work();
};

let POST: (r: Request) => Promise<Response>;

function req(body: unknown, opts: { origin?: string; ip?: string; raw?: string } = {}) {
  return new Request("http://localhost/api/report", {
    method: "POST",
    headers: { host: "localhost", origin: opts.origin ?? "http://localhost", "x-forwarded-for": opts.ip ?? "1.2.3.4", "content-type": "application/json" },
    body: opts.raw ?? JSON.stringify(body),
  });
}

const good = { name: "TypeError", message: "Cannot read x", stack: ["/_next/a.js:10"], route: "/", appVersion: "0.1.0" };

let error: ReturnType<typeof vi.spyOn>;
let warn: ReturnType<typeof vi.spyOn>;
let log: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  afterWork.length = 0;
  vi.resetModules();
  vi.stubEnv("SENTRY_DSN", "");
  error = vi.spyOn(console, "error").mockImplementation(() => {});
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  log = vi.spyOn(console, "log").mockImplementation(() => {});
  ({ POST } = await import("./route"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("/api/report", () => {
  it("writes the scrubbed report as one structured line with a fixed prefix, and answers 204", async () => {
    const res = await POST(req(good));
    expect(res.status).toBe(204);
    expect(error).toHaveBeenCalledTimes(1);
    const [prefix, line] = error.mock.calls[0] as [string, string];
    expect(prefix).toBe("[onbeat-report]");
    expect(JSON.parse(line)).toEqual(good);
    expect(line).not.toContain("\n");
  });

  it("scrubs again whatever the app sent, and drops fields it does not know", async () => {
    await POST(
      req({
        name: "TypeError",
        message: 'Unexpected "I want to see my daughter" from jo@example.com 1235850',
        stack: ["/_next/a.js:10", "she said hello:3"],
        route: "/p/ABC234?k=secret",
        appVersion: "0.1.0",
        transcript: "pick me up at six",
        text: "hello",
      }),
    );
    const out = String(error.mock.calls[0][1]);
    for (const leaked of ["daughter", "jo@example.com", "1235850", "she said", "ABC234", "secret", "pick me up", "transcript", "hello"]) expect(out, leaked).not.toContain(leaked);
    expect(JSON.parse(out)).toEqual({ name: "TypeError", message: "Unexpected [text] from [email] [n]", stack: ["/_next/a.js:10"], route: "/p/[code]", appVersion: "0.1.0" });
  });

  it("logs nothing else: no log, no warn, and no other error line", async () => {
    await POST(req(good));
    await POST(req({ nope: 1 }));
    await POST(req(null, { raw: "{not json" }));
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it("answers 400 for a body that is not a report, and logs nothing", async () => {
    for (const bad of [{ name: "x" }, [], "text", 5]) expect((await POST(req(bad))).status, JSON.stringify(bad)).toBe(400);
    expect((await POST(req(null, { raw: "{not json" }))).status).toBe(400);
    expect(error).not.toHaveBeenCalled();
  });

  it("answers 413 for a body over 8 KB", async () => {
    expect((await POST(req({ ...good, message: "x".repeat(9000) }))).status).toBe(413);
    expect(error).not.toHaveBeenCalled();
  });

  it("refuses another site", async () => {
    expect((await POST(req(good, { origin: "https://evil.example" }))).status).toBe(403);
    expect(error).not.toHaveBeenCalled();
  });

  it("is rate limited to 20 a minute per address", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 22; i++) statuses.push((await POST(req(good))).status);
    expect(statuses.slice(0, 20).every((s) => s === 204)).toBe(true);
    expect(statuses.slice(20)).toEqual([429, 429]);
    expect((await POST(req(good, { ip: "5.6.7.8" }))).status).toBe(204);
  });

  it("forwards the scrubbed report to Sentry only when SENTRY_DSN is set", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await POST(req(good));
    await runAfter();
    expect(fetchMock).not.toHaveBeenCalled();

    vi.stubEnv("SENTRY_DSN", "https://pub@o1.ingest.sentry.io/12");
    await POST(req({ ...good, message: 'Bad "private words"' }));
    await runAfter();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://o1.ingest.sentry.io/api/12/envelope/");
    expect(String(init.body)).toContain("Bad [text]");
    expect(String(init.body)).not.toContain("private words");
  });

  it("still answers 204 when Sentry is down", async () => {
    vi.stubEnv("SENTRY_DSN", "https://pub@o1.ingest.sentry.io/12");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect((await POST(req(good))).status).toBe(204);
    await expect(runAfter()).resolves.toBeUndefined();
  });

  it("answers 204 without waiting for Sentry: the forward is left to run after the response", async () => {
    vi.stubEnv("SENTRY_DSN", "https://pub@o1.ingest.sentry.io/12");
    const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", fetchMock);
    const started = Date.now();
    expect((await POST(req(good))).status).toBe(204);
    expect(Date.now() - started).toBeLessThan(500);
    // Nothing was sent yet; it is queued for after the response.
    expect(fetchMock).not.toHaveBeenCalled();
    expect(afterWork).toHaveLength(1);
  });
});

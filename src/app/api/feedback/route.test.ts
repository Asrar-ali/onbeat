// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

let ipCount = 0;
function post(data: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/feedback", {
    method: "POST",
    body: typeof data === "string" ? data : JSON.stringify(data),
    headers: { "content-type": "application/json", host: "localhost", origin: "http://localhost", "x-forwarded-for": `10.2.0.${++ipCount}`, ...headers },
  });
}

const good = { message: "The Words screen was easy to use.", category: "idea", appVersion: "0.1.0" };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/feedback", () => {
  it("answers 204 with the address to write to when there is no webhook, and sends nothing itself", async () => {
    vi.stubEnv("FEEDBACK_WEBHOOK_URL", "");
    vi.stubEnv("FEEDBACK_EMAIL", "team@example.org");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const { POST } = await import("./route");
    const res = await POST(post(good));
    expect(res.status).toBe(204);
    expect(res.headers.get("x-feedback-email")).toBe("team@example.org");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("answers 204 with no address when neither is set", async () => {
    vi.stubEnv("FEEDBACK_WEBHOOK_URL", "");
    vi.stubEnv("FEEDBACK_EMAIL", "");
    const { POST } = await import("./route");
    const res = await POST(post(good));
    expect(res.status).toBe(204);
    expect(res.headers.get("x-feedback-email")).toBeNull();
  });

  it("forwards the three fields, and only those, to FEEDBACK_WEBHOOK_URL, and answers 200", async () => {
    vi.stubEnv("FEEDBACK_WEBHOOK_URL", "https://hooks.example.org/feedback");
    vi.stubEnv("FEEDBACK_EMAIL", "team@example.org");
    const fetchSpy = vi.fn(async () => new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    const { POST } = await import("./route");
    const res = await POST(post(good));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://hooks.example.org/feedback");
    expect(init.method).toBe("POST");
    expect(Object.keys(JSON.parse(init.body as string)).sort()).toEqual(["appVersion", "category", "message"]);
    expect(JSON.parse(init.body as string)).toEqual(good);
  });

  it("answers 502 when the webhook fails, and does not echo anything back", async () => {
    vi.stubEnv("FEEDBACK_WEBHOOK_URL", "https://hooks.example.org/feedback");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 500 })));
    const { POST } = await import("./route");
    const res = await POST(post(good));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "unavailable" });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect((await POST(post(good))).status).toBe(502);
  });

  it("refuses a body with anything else in it, so a conversation can't ride along", async () => {
    const { POST } = await import("./route");
    for (const extra of [{ lines: ["hello"] }, { transcript: "x" }, { notes: [] }]) {
      expect((await POST(post({ ...good, ...extra }))).status, JSON.stringify(extra)).toBe(400);
    }
  });

  it("refuses an empty or too long message, an unknown category, bad JSON and a big body", async () => {
    const { POST } = await import("./route");
    for (const bad of [
      { ...good, message: "   " },
      { ...good, message: "x".repeat(2001) },
      { ...good, category: "spam" },
      { message: "hi" },
      { ...good, appVersion: 3 },
      "not json",
      [],
    ]) {
      expect((await POST(post(bad))).status, JSON.stringify(bad).slice(0, 40)).toBe(400);
    }
    expect((await POST(post("x".repeat(20_000)))).status).toBe(413);
  });

  it("refuses another site, and a sixth request a minute from one address", async () => {
    const { POST } = await import("./route");
    expect((await POST(post(good, { origin: "https://evil.example" }))).status).toBe(403);
    const same = { "x-forwarded-for": "10.9.9.9" };
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await POST(post(good, same))).status);
    expect(codes.slice(0, 5)).toEqual([204, 204, 204, 204, 204]);
    expect(codes[5]).toBe(429);
  });

  it("never writes the message anywhere", async () => {
    vi.stubEnv("FEEDBACK_WEBHOOK_URL", "https://hooks.example.org/feedback");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 500 })));
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const { POST } = await import("./route");
    await POST(post({ ...good, message: "SECRET-WORDS" }));
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain("SECRET-WORDS");
    spies.forEach((s) => s.mockRestore());
  });
});

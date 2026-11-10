// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let POST: (r: Request) => Promise<Response>;

function req(opts: { origin?: string; ip?: string } = {}) {
  return new Request("http://localhost/api/warm", {
    method: "POST",
    headers: { host: "localhost", origin: opts.origin ?? "http://localhost", "x-forwarded-for": opts.ip ?? "1.2.3.4" },
  });
}

/** A fetch that never answers: the model load is still going on. */
const loading = () => vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))));

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("LOCAL_LLM_URL", "http://127.0.0.1:11434/v1");
  vi.stubEnv("LOCAL_LLM_MODEL", "qwen2.5:7b");
  vi.stubEnv("LOCAL_LLM_KEEP_ALIVE", "");
  ({ POST } = await import("./route"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("/api/warm", () => {
  it("starts loading the local model with an empty prompt and keep_alive, and answers 204 without waiting for the load", async () => {
    const fetchMock = loading();
    vi.stubGlobal("fetch", fetchMock);
    const started = Date.now();
    const res = await POST(req());
    expect(res.status).toBe(204);
    expect(Date.now() - started).toBeLessThan(500);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:11434/api/generate");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ model: "qwen2.5:7b", prompt: "", keep_alive: "30m", stream: false });
  });

  it("takes keep_alive from LOCAL_LLM_KEEP_ALIVE", async () => {
    vi.stubEnv("LOCAL_LLM_KEEP_ALIVE", "2h");
    const fetchMock = loading();
    vi.stubGlobal("fetch", fetchMock);
    await POST(req());
    expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toMatchObject({ keep_alive: "2h" });
  });

  it("warms at most once per 5 minutes per process, then again", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const fetchMock = loading();
    vi.stubGlobal("fetch", fetchMock);
    expect((await POST(req())).status).toBe(204);
    vi.setSystemTime(Date.now() + 5 * 60_000 - 1000);
    expect((await POST(req())).status).toBe(204);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 2000);
    expect((await POST(req())).status).toBe(204);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("tries again at once when the local server was not there", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    vi.stubGlobal("fetch", fetchMock);
    expect((await POST(req())).status).toBe(204);
    await new Promise((r) => setTimeout(r, 10));
    expect((await POST(req())).status).toBe(204);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does nothing, and still answers 204, when no local server is set up", async () => {
    vi.stubEnv("LOCAL_LLM_URL", "");
    const fetchMock = loading();
    vi.stubGlobal("fetch", fetchMock);
    expect((await POST(req())).status).toBe(204);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses another site", async () => {
    const fetchMock = loading();
    vi.stubGlobal("fetch", fetchMock);
    expect((await POST(req({ origin: "https://evil.example" }))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("is rate limited per address", async () => {
    vi.stubGlobal("fetch", loading());
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await POST(req())).status);
    expect(statuses.slice(0, 10).every((s) => s === 204)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });
});

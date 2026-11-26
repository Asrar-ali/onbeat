// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeWav } from "@/lib/hearing/wav";

const wav = encodeWav(new Float32Array(16000), 16000);
let ip = 0;
function post(body: BodyInit, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/transcribe", {
    method: "POST",
    body,
    headers: { host: "localhost", origin: "http://localhost", "x-forwarded-for": `10.1.0.${++ip}`, "content-type": "audio/wav", ...headers },
  });
}
function get(headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/transcribe", { method: "GET", headers: { host: "localhost", "x-forwarded-for": `10.2.0.${++ip}`, ...headers } });
}
const nova = (transcript: string) => ({ result: { results: { channels: [{ alternatives: [{ transcript }] }] } } });
const isScribe = (url: unknown) => String(url).startsWith("https://api.elevenlabs.io/v1/speech-to-text");
const isNova = (url: unknown) => String(url).includes("/ai/run/@cf/deepgram/nova-3");

describe("POST /api/transcribe with Deepgram only", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "acct");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "token");
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sends the WAV to Nova-3, returns its text and says Deepgram answered", async () => {
    fetchMock.mockResolvedValue(Response.json(nova(" What size would you like? ")));
    const { POST } = await import("./route");
    const res = await POST(post(wav as BodyInit));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-onbeat-captions")).toBe("deepgram");
    expect(await res.json()).toEqual({ text: "What size would you like?" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/accounts/acct/ai/run/@cf/deepgram/nova-3");
    expect(init.headers.authorization).toBe("Bearer token");
    expect((init.body as Uint8Array).byteLength).toBe(wav.byteLength);
  });

  it("refuses other sites, oversized and non-WAV bodies", async () => {
    const { POST } = await import("./route");
    expect((await POST(post(wav as BodyInit, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await POST(post(new Uint8Array(1_300_000)))).status).toBe(413);
    expect((await POST(post("hello")))).toHaveProperty("status", 400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says unavailable when Cloudflare refuses, fails or has no keys", async () => {
    const { POST } = await import("./route");
    fetchMock.mockResolvedValueOnce(new Response("used up your daily free allocation", { status: 429 }));
    expect((await POST(post(wav as BodyInit))).status).toBe(503);
    fetchMock.mockRejectedValueOnce(new TypeError("network"));
    expect((await POST(post(wav as BodyInit))).status).toBe(503);
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "");
    const unconfigured = await POST(post(wav as BodyInit));
    expect(unconfigured.status).toBe(503);
    expect(await unconfigured.json()).toEqual({ error: "unavailable" });
  });

  it("limits each address to 60 turns a minute", async () => {
    fetchMock.mockImplementation(async () => Response.json(nova("hi")));
    const { POST } = await import("./route");
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) statuses.push((await POST(post(wav as BodyInit, { "x-forwarded-for": "10.9.9.9" }))).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(60);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe("POST /api/transcribe with ElevenLabs", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubEnv("ELEVENLABS_API_KEY", "xi-key");
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "acct");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "token");
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("answers with Scribe's text and the x-onbeat-captions header, without calling Cloudflare", async () => {
    fetchMock.mockImplementation(async (url: string) => (isScribe(url) ? Response.json({ text: "(laughter) Can I have your name?" }) : Response.json(nova("wrong"))));
    const { POST } = await import("./route");
    const res = await POST(post(wav as BodyInit));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-onbeat-captions")).toBe("elevenlabs");
    expect(await res.json()).toEqual({ text: "Can I have your name?" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[0][1].headers as Record<string, string>)["xi-api-key"]).toBe("xi-key");
  });

  it("falls back to Deepgram when ElevenLabs fails, and says Deepgram answered", async () => {
    fetchMock.mockImplementation(async (url: string) => (isScribe(url) ? new Response("busy", { status: 500 }) : Response.json(nova("Backup text."))));
    const { POST } = await import("./route");
    const res = await POST(post(wav as BodyInit));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-onbeat-captions")).toBe("deepgram");
    expect(await res.json()).toEqual({ text: "Backup text." });
    expect(fetchMock.mock.calls.map((c) => isScribe(c[0]))).toEqual([true, false]);
  });

  it("falls back to Deepgram when ElevenLabs throws", async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (isScribe(url)) throw new TypeError("network");
      return Response.json(nova("Backup."));
    });
    const { POST } = await import("./route");
    expect((await POST(post(wav as BodyInit))).headers.get("x-onbeat-captions")).toBe("deepgram");
  });

  it("says unavailable when both fail", async () => {
    fetchMock.mockImplementation(async (url: string) => (isScribe(url) ? new Response("x", { status: 500 }) : new Response("x", { status: 429 })));
    const { POST } = await import("./route");
    const res = await POST(post(wav as BodyInit));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect(res.headers.get("x-onbeat-captions")).toBeNull();
  });

  it("says unavailable, without a second call, when ElevenLabs fails and Cloudflare is not set up", async () => {
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "");
    fetchMock.mockResolvedValue(new Response("x", { status: 500 }));
    const { POST } = await import("./route");
    expect((await POST(post(wav as BodyInit))).status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("skips the backup when too little of the 4.2 s is left", async () => {
    vi.useFakeTimers();
    try {
      fetchMock.mockImplementation(async (url: string) => {
        if (isScribe(url)) {
          vi.advanceTimersByTime(3_600);
          return new Response("x", { status: 500 });
        }
        return Response.json(nova("late"));
      });
      const { POST } = await import("./route");
      expect((await POST(post(wav as BodyInit))).status).toBe(503);
      expect(fetchMock.mock.calls.some((c) => isNova(c[0]))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses only Deepgram when ELEVENLABS_CAPTIONS=0", async () => {
    vi.stubEnv("ELEVENLABS_CAPTIONS", "0");
    fetchMock.mockResolvedValue(Response.json(nova("Hi.")));
    const { POST } = await import("./route");
    const res = await POST(post(wav as BodyInit));
    expect(res.headers.get("x-onbeat-captions")).toBe("deepgram");
    expect(fetchMock.mock.calls.some((c) => isScribe(c[0]))).toBe(false);
  });
});

describe("GET /api/transcribe", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "");
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("names the service, and calls nothing", async () => {
    const { GET } = await import("./route");
    expect(await (await GET(get())).json()).toEqual({ service: null });
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "acct");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "token");
    expect(await (await GET(get())).json()).toEqual({ service: "deepgram" });
    vi.stubEnv("ELEVENLABS_API_KEY", "xi-key");
    expect(await (await GET(get())).json()).toEqual({ service: "elevenlabs" });
    vi.stubEnv("ELEVENLABS_CAPTIONS", "0");
    expect(await (await GET(get())).json()).toEqual({ service: "deepgram" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says none when captions are switched off or in private mode", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "xi-key");
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "acct");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "token");
    const { GET } = await import("./route");
    vi.stubEnv("TRANSCRIBE_DISABLED", "1");
    expect(await (await GET(get())).json()).toEqual({ service: null });
    vi.stubEnv("TRANSCRIBE_DISABLED", "");
    vi.stubEnv("ROUTER_PRIVATE_MODE", "1");
    expect(await (await GET(get())).json()).toEqual({ service: null });
  });

  it("refuses other sites and limits each address to 10 a minute", async () => {
    const { GET } = await import("./route");
    expect((await GET(get({ origin: "https://evil.example" }))).status).toBe(403);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await GET(get({ "x-forwarded-for": "10.8.8.8" }))).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(10);
    expect(statuses.at(-1)).toBe(429);
  });
});

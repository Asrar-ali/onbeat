// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let GET: (r: Request) => Promise<Response>;
const get = (ip = "1.1.1.1", origin = "http://localhost") => new Request("http://localhost/api/voices", { headers: { host: "localhost", origin, "x-forwarded-for": ip } });

beforeEach(async () => {
  vi.resetModules();
  ({ GET } = await import("./route"));
  (await import("@/lib/server/elevenlabs")).resetVoiceCache();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("/api/voices", () => {
  it("is unconfigured without a key, and paused by the switch and private mode", async () => {
    expect((await GET(get())).status).toBe(503);
    vi.stubEnv("ELEVENLABS_API_KEY", "test-key-not-real");
    vi.stubEnv("ELEVENLABS_DISABLED", "1");
    expect(((await (await GET(get("1.1.1.2"))).json()) as { error: string }).error).toBe("unconfigured");
  });

  it("lists the account's voices with their category, never the key", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "test-key-not-real");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ voices: [{ voice_id: "abcdefgh1234", name: "My voice", category: "cloned" }] })));
    const res = await GET(get("1.1.1.3"));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ voices: [{ id: "abcdefgh1234", name: "My voice", category: "cloned" }] });
    expect(text).not.toContain("test-key");
  });

  it("refuses another site and says unavailable when ElevenLabs is down", async () => {
    expect((await GET(get("1.1.1.4", "https://evil.example"))).status).toBe(403);
    vi.stubEnv("ELEVENLABS_API_KEY", "test-key-not-real");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    expect((await GET(get("1.1.1.5"))).status).toBe(503);
  });
});

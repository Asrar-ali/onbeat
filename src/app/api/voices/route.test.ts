// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let GET: (r: Request) => Promise<Response>;
const get = (ip = "1.1.1.1", origin = "http://localhost") =>
  new Request("http://localhost/api/voices", {
    headers: { host: "localhost", origin, "x-forwarded-for": ip },
  });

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
    expect(
      ((await (await GET(get("1.1.1.2"))).json()) as { error: string }).error,
    ).toBe("unconfigured");
  });

  const account = {
    voices: [
      { voice_id: "abcdefgh1234", name: "My voice", category: "cloned" },
      { voice_id: "zyxwvuts9876", name: "Rachel", category: "premade" },
    ],
  };

  it("lists the stock voices with their category, never a cloned one, and never the key", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "test-key-not-real");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(account)),
    );
    const res = await GET(get("1.1.1.3"));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({
      voices: [{ id: "zyxwvuts9876", name: "Rachel", category: "premade" }],
      standIn: false,
    });
    expect(text).not.toContain("test-key");
  });

  it("lists a cloned voice only when ELEVENLABS_VOICE_IDS names it", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", "test-key-not-real");
    vi.stubEnv("ELEVENLABS_VOICE_IDS", "abcdefgh1234");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(account)),
    );
    const body = (await (await GET(get("1.1.1.6"))).json()) as {
      voices: { id: string; category: string }[];
    };
    expect(body.voices.map((v) => [v.id, v.category])).toEqual([
      ["abcdefgh1234", "cloned"],
      ["zyxwvuts9876", "premade"],
    ]);
  });

  it("refuses another site and says unavailable when ElevenLabs is down", async () => {
    expect((await GET(get("1.1.1.4", "https://evil.example"))).status).toBe(
      403,
    );
    vi.stubEnv("ELEVENLABS_API_KEY", "test-key-not-real");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("", { status: 500 })),
    );
    expect((await GET(get("1.1.1.5"))).status).toBe(503);
  });

  it("says whether an OnBeat voice is spoken by ElevenLabs, as a yes or no only", async () => {
    const premade = { voices: [{ voice_id: "zyxwvuts9876", name: "Rachel", category: "premade", labels: { gender: "female", accent: "american" } }] };
    vi.stubEnv("ELEVENLABS_API_KEY", "test-key-not-real");
    vi.stubEnv("ELEVENLABS_STAND_IN", "1");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(premade)));
    const on = await (await GET(get("1.1.1.30"))).text();
    expect(JSON.parse(on).standIn).toBe(true);
    expect(on).not.toContain("test-key");
    // A voice server of the operator's own speaks OnBeat voices: no stand-in.
    vi.stubEnv("MODAL_SPEAK_URL", "https://x.modal.run");
    vi.stubEnv("MODAL_TOKEN_ID", "id");
    vi.stubEnv("MODAL_TOKEN_SECRET", "secret");
    expect(((await (await GET(get("1.1.1.31"))).json()) as { standIn: boolean }).standIn).toBe(false);
  });
});

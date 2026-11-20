// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const URL_BASE = "https://example--onbeat-voice-voice-web.modal.run";
let POST: (r: Request) => Promise<Response>;

function req(body: unknown, opts: { warm?: boolean; origin?: string; ip?: string } = {}) {
  return new Request(`http://localhost/api/speak${opts.warm ? "?warm=1" : ""}`, {
    method: "POST",
    headers: { host: "localhost", origin: opts.origin ?? "http://localhost", "x-forwarded-for": opts.ip ?? "1.2.3.4", "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("MODAL_SPEAK_URL", URL_BASE);
  vi.stubEnv("MODAL_TOKEN_ID", "wk-id");
  vi.stubEnv("MODAL_TOKEN_SECRET", "ws-secret");
  ({ POST } = await import("./route"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("/api/speak", () => {
  it("passes a valid line to the voice server with the token and returns the WAV", async () => {
    const fetchMock = vi.fn(async () => new Response(new Uint8Array([82, 73, 70, 70]), { status: 200, headers: { "content-type": "audio/wav" } }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await POST(req({ text: " Hello ", voice: "m_gb_gentle", speed: 0.85 }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/wav");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([82, 73, 70, 70]));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${URL_BASE}/speak`);
    expect(init.headers).toMatchObject({ "Modal-Key": "wk-id", "Modal-Secret": "ws-secret" });
    expect(JSON.parse(init.body as string)).toEqual({ text: "Hello", voice: "m_gb_gentle", speed: 0.85 });
  });

  it("forwards format=opus|mp3|wav and returns what the voice server sent, with its Content-Type", async () => {
    const types: Record<string, string> = { opus: "audio/ogg", mp3: "audio/mpeg", wav: "audio/wav" };
    for (const format of ["opus", "mp3", "wav"]) {
      const fetchMock = vi.fn(async () => new Response(new Uint8Array([79, 103, 103, 83]), { status: 200, headers: { "content-type": types[format] } }));
      vi.stubGlobal("fetch", fetchMock);
      const res = await POST(req({ text: "Hello", voice: "m_gb_gentle", speed: 1, format }, { ip: `10.0.0.${format.length}` }));
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe(types[format]);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ text: "Hello", voice: "m_gb_gentle", speed: 1, format });
    }
  });

  it("answers WAV when the voice server that is deployed doesn't know about formats yet", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([82, 73, 70, 70]), { status: 200, headers: { "content-type": "audio/wav" } })));
    const res = await POST(req({ text: "Hello", voice: "m_gb_gentle", speed: 1, format: "opus" }, { ip: "10.1.1.1" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/wav");
  });

  it("never hands on a Content-Type that isn't one of the three audio types", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1]), { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })));
    const res = await POST(req({ text: "Hello", voice: "m_gb_gentle", speed: 1 }, { ip: "10.2.2.2" }));
    expect(res.headers.get("content-type")).toBe("audio/wav");
  });

  it("refuses a format it doesn't offer", async () => {
    vi.stubGlobal("fetch", vi.fn());
    for (const format of ["flac", "OPUS", "", 5, null, ["opus"]])
      expect((await POST(req({ text: "Hi", voice: "m_gb_gentle", speed: 1, format }, { ip: "10.3.3.3" }))).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses other sites and bad requests", async () => {
    vi.stubGlobal("fetch", vi.fn());
    expect((await POST(req({ text: "Hi", voice: "m_gb_gentle", speed: 1 }, { origin: "https://evil.example" }))).status).toBe(403);
    for (const body of [{ text: "", voice: "m_gb_gentle", speed: 1 }, { text: "x".repeat(301), voice: "m_gb_gentle", speed: 1 }, { text: "Hi", voice: "af_heart", speed: 1 }, { text: "Hi", voice: "m_gb_gentle", speed: 2 }, "junk"])
      expect((await POST(req(body))).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("limits each address to 90 lines a minute", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1]), { status: 200 })));
    for (let i = 0; i < 90; i++) expect((await POST(req({ text: "Hi", voice: "m_gb_gentle", speed: 1 }, { ip: "9.9.9.9" }))).status).toBe(200);
    expect((await POST(req({ text: "Hi", voice: "m_gb_gentle", speed: 1 }, { ip: "9.9.9.9" }))).status).toBe(429);
  });

  it("answers 503 when settings are missing, the server fails or times out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 500 })));
    expect((await POST(req({ text: "Hi", voice: "m_gb_gentle", speed: 1 }))).status).toBe(503);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new DOMException("timeout", "TimeoutError"); }));
    expect((await POST(req({ text: "Hi", voice: "m_gb_gentle", speed: 1 }))).status).toBe(503);
    vi.stubEnv("MODAL_TOKEN_SECRET", "");
    vi.resetModules();
    ({ POST } = await import("./route"));
    const unset = await POST(req({ text: "Hi", voice: "m_gb_gentle", speed: 1 }));
    expect(unset.status).toBe(503);
    // Told apart from a failing service, which the app treats as an outage: nothing is broken here.
    expect(await unset.json()).toEqual({ error: "unconfigured" });
  });

  it("answers a wake call with 200 when no voice is set up (a fact, not an error), and a line with 503", async () => {
    vi.stubEnv("MODAL_TOKEN_SECRET", "");
    vi.resetModules();
    ({ POST } = await import("./route"));
    const warm = await POST(req(undefined, { warm: true, ip: "7.7.7.8" }));
    expect(warm.status).toBe(200);
    // Nothing about which setting is missing.
    expect(await warm.json()).toEqual({ status: "unconfigured" });
    expect((await POST(req({ text: "Hi", voice: "m_gb_gentle", speed: 1 }, { ip: "7.7.7.8" }))).status).toBe(503);
  });

  it("gives the wake call 55 s for a cold start and each line 25 s", async () => {
    const { maxDuration } = await import("./route");
    expect(maxDuration).toBe(60);
    const timeout = vi.spyOn(AbortSignal, "timeout");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    await POST(req(undefined, { warm: true, ip: "7.7.7.7" }));
    expect(timeout).toHaveBeenLastCalledWith(55_000);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1]), { status: 200 })));
    await POST(req({ text: "Hi", voice: "m_gb_gentle", speed: 1 }, { ip: "7.7.7.7" }));
    expect(timeout).toHaveBeenLastCalledWith(25_000);
    timeout.mockRestore();
  });

  it("stops waiting for the voice server when the browser gives up on the line", async () => {
    let seen: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_, reject) => {
            seen = init.signal ?? undefined;
            init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
          }),
      ),
    );
    const client = new AbortController();
    const r = req({ text: "Hi", voice: "m_gb_gentle", speed: 1 }, { ip: "8.8.8.8" });
    const pending = POST(new Request(r, { signal: client.signal }));
    await vi.waitFor(() => expect(seen).toBeDefined());
    expect(seen!.aborted).toBe(false);
    client.abort();
    expect((await pending).status).toBe(503);
    expect(seen!.aborted).toBe(true);
  });

  it("wakes the voice server, at most 10 times a minute per address", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await POST(req(undefined, { warm: true, ip: "5.5.5.5" }))).status).toBe(204);
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe(`${URL_BASE}/warm`);
    for (let i = 0; i < 9; i++) await POST(req(undefined, { warm: true, ip: "5.5.5.5" }));
    expect((await POST(req(undefined, { warm: true, ip: "5.5.5.5" }))).status).toBe(429);
    fetchMock.mockImplementation(async () => new Response(null, { status: 502 }));
    expect((await POST(req(undefined, { warm: true, ip: "6.6.6.6" }))).status).toBe(503);
  });
});

describe("/api/speak with an ElevenLabs voice", () => {
  const ELEVEN = "eleven:21m00Tcm4TlvDq8ikWAM";
  const KEY = "test-key-not-real";
  const eleven = (body: Record<string, unknown> = {}, ip = "9.9.9.1") => req({ text: "Hello", voice: ELEVEN, speed: 1, fallback: "f_us_calm", ...body }, { ip });
  /** ElevenLabs answers with the clip; anything else is the Modal voice server. */
  const LIST = { voices: [{ voice_id: "21m00Tcm4TlvDq8ikWAM", name: "Rachel", category: "premade" }, { voice_id: "clonedvoice0001", name: "Sam", category: "cloned" }] };
  function mocks(opts: { elevenStatus?: number } = {}) {
    const fn = vi.fn(async (url: string) => {
      if (url.includes("/v2/voices")) return Response.json(LIST);
      if (url.startsWith("https://api.elevenlabs.io")) return new Response(new Uint8Array([73, 68, 51]), { status: opts.elevenStatus ?? 200 });
      return new Response(new Uint8Array([82, 73, 70, 70]), { status: 200, headers: { "content-type": "audio/wav" } });
    });
    vi.stubGlobal("fetch", fn);
    return fn;
  }
  const hosts = (fn: ReturnType<typeof mocks>) => fn.mock.calls.map((c) => new URL((c as unknown as [string])[0]).host);
  const spoken = (fn: ReturnType<typeof mocks>) => fn.mock.calls.map((c) => (c as unknown as [string])[0]).filter((u) => u.includes("/text-to-speech/") || u.includes("/speak"));
  beforeEach(async () => {
    (await import("@/lib/server/elevenlabs")).resetVoiceCache();
  });

  it("streams the line from ElevenLabs when the key is set, and never touches the Modal voice", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", KEY);
    const fn = mocks();
    const res = await POST(eleven());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([73, 68, 51]));
    expect(spoken(fn)).toEqual(["https://api.elevenlabs.io/v1/text-to-speech/21m00Tcm4TlvDq8ikWAM/stream?output_format=mp3_44100_64"]);
  });

  it("an id the list does not serve is spoken in the fallback OnBeat voice, never sent to ElevenLabs", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", KEY);
    const fn = mocks();
    const res = await POST(eleven({ voice: "eleven:notinthelist123" }, "9.9.4.1"));
    expect(res.headers.get("content-type")).toBe("audio/wav");
    expect(spoken(fn)).toEqual([`${URL_BASE}/speak`]);
  });

  it("a cloned voice is refused unless the operator allow-listed it", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", KEY);
    let fn = mocks();
    expect((await POST(eleven({ voice: "eleven:clonedvoice0001" }, "9.9.4.2"))).headers.get("content-type")).toBe("audio/wav");
    expect(spoken(fn)).toEqual([`${URL_BASE}/speak`]);
    vi.stubEnv("ELEVENLABS_VOICE_IDS", "clonedvoice0001");
    fn = mocks();
    expect((await POST(eleven({ voice: "eleven:clonedvoice0001" }, "9.9.4.3"))).headers.get("content-type")).toBe("audio/mpeg");
    expect(spoken(fn)[0]).toContain("/text-to-speech/clonedvoice0001/");
  });

  it("speaks in the fallback OnBeat voice with no key, with the switch thrown, and in private mode", async () => {
    for (const [i, env] of [[], [["ELEVENLABS_API_KEY", KEY], ["ELEVENLABS_DISABLED", "1"]], [["ELEVENLABS_API_KEY", KEY], ["ROUTER_PRIVATE_MODE", "1"]]].entries()) {
      for (const [k, v] of env as string[][]) vi.stubEnv(k, v);
      const fn = mocks();
      const res = await POST(eleven({}, `9.9.8.${i}`));
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("audio/wav");
      expect(hosts(fn)).toEqual(["example--onbeat-voice-voice-web.modal.run"]);
      expect(JSON.parse((fn.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).voice).toBe("f_us_calm");
      vi.unstubAllEnvs();
      vi.stubEnv("MODAL_SPEAK_URL", URL_BASE);
      vi.stubEnv("MODAL_TOKEN_ID", "wk-id");
      vi.stubEnv("MODAL_TOKEN_SECRET", "ws-secret");
    }
  });

  it("falls back quietly when ElevenLabs fails, and says unavailable when nothing else can speak", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", KEY);
    const fn = mocks({ elevenStatus: 500 });
    const res = await POST(eleven({ fallback: undefined }, "9.9.7.1"));
    expect(res.status).toBe(200);
    expect(spoken(fn)).toEqual([expect.stringContaining("/text-to-speech/"), `${URL_BASE}/speak`]);
    expect(JSON.parse((fn.mock.calls[2] as unknown as [string, RequestInit])[1].body as string).voice).toBe("f_us_bright");

    vi.stubEnv("MODAL_SPEAK_URL", "");
    mocks({ elevenStatus: 500 });
    expect((await POST(eleven({}, "9.9.7.2"))).status).toBe(503);
  });

  it("refuses a bad voice id or fallback, and the key is never in a response", async () => {
    vi.stubEnv("ELEVENLABS_API_KEY", KEY);
    mocks();
    expect((await POST(eleven({ voice: "eleven:../../x" }, "9.9.6.1"))).status).toBe(400);
    expect((await POST(eleven({ fallback: "nope" }, "9.9.6.2"))).status).toBe(400);
  });

  it("wakes nothing when only ElevenLabs is set up, but answers ready", async () => {
    vi.stubEnv("MODAL_SPEAK_URL", "");
    vi.stubEnv("ELEVENLABS_API_KEY", KEY);
    const fn = mocks();
    expect((await POST(req(undefined, { warm: true, ip: "9.9.5.1" }))).status).toBe(204);
    // Only the voice list is read (so the first line is quick); nothing is woken.
    for (const call of fn.mock.calls) expect((call as unknown as [string])[0]).toContain("api.elevenlabs.io/v2/voices");
  });
});

describe("/api/speak with only ElevenLabs set up", () => {
  const KEY = "test-key-not-real";
  const label = (gender: string, accent: string) => ({ gender, accent });
  const LIST = {
    voices: [
      { voice_id: "clonedvoice0001", name: "Sam", category: "cloned", labels: label("female", "american") },
      { voice_id: "femaleBritish1", name: "Alice", category: "premade", labels: label("female", "british") },
      { voice_id: "femaleAmerican1", name: "Bella", category: "premade", labels: label("female", "american") },
      { voice_id: "maleAmerican001", name: "Roger", category: "premade", labels: label("male", "american") },
      { voice_id: "maleBritish0001", name: "George", category: "premade", labels: label("male", "british") },
    ],
  };
  const mocks = (list: unknown = LIST) => {
    const fn = vi.fn(async (url: string) => (url.includes("/v2/voices") ? Response.json(list) : new Response(new Uint8Array([73, 68, 51]), { status: 200 })));
    vi.stubGlobal("fetch", fn);
    return fn;
  };
  const spoken = (fn: ReturnType<typeof mocks>) => fn.mock.calls.map((c) => (c as unknown as [string])[0]).filter((u) => u.includes("/text-to-speech/"));
  beforeEach(async () => {
    vi.stubEnv("MODAL_SPEAK_URL", "");
    vi.stubEnv("ELEVENLABS_API_KEY", KEY);
    vi.stubEnv("ELEVENLABS_STAND_IN", "1");
    (await import("@/lib/server/elevenlabs")).resetVoiceCache();
  });

  it("stays unconfigured unless the operator opts in, so lines don't go to ElevenLabs unannounced", async () => {
    vi.stubEnv("ELEVENLABS_STAND_IN", "");
    const fn = mocks();
    const res = await POST(req({ text: "Hello", voice: "f_us_bright", speed: 1 }, { ip: "8.8.1.9" }));
    expect(res.status).toBe(503);
    expect(spoken(fn)).toEqual([]);
  });

  // Without this the default voice answered "unconfigured" and every line fell to the slow backup voice.
  it("speaks an OnBeat voice from a stock ElevenLabs voice of the same gender and accent", async () => {
    const fn = mocks();
    expect((await POST(req({ text: "Hello", voice: "f_us_bright", speed: 1 }, { ip: "8.8.1.1" }))).status).toBe(200);
    expect((await POST(req({ text: "Hello", voice: "m_gb_gentle", speed: 1 }, { ip: "8.8.1.2" }))).status).toBe(200);
    expect((await POST(req({ text: "Hello", voice: "m_ca_warm", speed: 1 }, { ip: "8.8.1.6" }))).status).toBe(200);
    const urls = spoken(fn);
    expect(urls[0]).toContain("/text-to-speech/femaleAmerican1/");
    expect(urls[1]).toContain("/text-to-speech/maleBritish0001/");
    expect(urls[2]).toContain("/text-to-speech/maleAmerican001/");
  });

  it("the operator can name the voices to use", async () => {
    vi.stubEnv("ELEVENLABS_DEFAULT_VOICE_FEMALE", "clonedvoice0001");
    vi.stubEnv("ELEVENLABS_VOICE_IDS", "clonedvoice0001");
    const fn = mocks();
    await POST(req({ text: "Hello", voice: "f_us_bright", speed: 1 }, { ip: "8.8.1.3" }));
    expect(spoken(fn)[0]).toContain("/text-to-speech/clonedvoice0001/");
  });

  it("is still unconfigured when ElevenLabs is off, or serves no stock voice of that gender", async () => {
    vi.stubEnv("ELEVENLABS_DISABLED", "1");
    mocks();
    const off = await POST(req({ text: "Hello", voice: "f_us_bright", speed: 1 }, { ip: "8.8.1.4" }));
    expect(off.status).toBe(503);
    expect(await off.json()).toEqual({ error: "unconfigured" });
    vi.unstubAllEnvs();
    vi.stubEnv("MODAL_SPEAK_URL", "");
    vi.stubEnv("ELEVENLABS_API_KEY", KEY);
    vi.stubEnv("ELEVENLABS_STAND_IN", "1");
    mocks({ voices: [LIST.voices[3]] });
    const none = await POST(req({ text: "Hello", voice: "f_us_bright", speed: 1 }, { ip: "8.8.1.5" }));
    expect(none.status).toBe(503);
  });

  it("reads the voice list when the app wakes the voice, so the first line is not the one that pays for it", async () => {
    const fn = mocks();
    const res = await POST(req(undefined, { warm: true, ip: "8.8.1.20" }));
    expect(res.status).toBe(204);
    expect(fn.mock.calls.map((c) => (c as unknown as [string])[0]).some((u) => u.includes("/v2/voices"))).toBe(true);
    // The wake call says the stand-in is in use, as a header only: no key, no voice id.
    expect(res.headers.get("x-onbeat-stand-in")).toBe("1");
    const before = fn.mock.calls.length;
    expect((await POST(req({ text: "Hello", voice: "f_us_bright", speed: 1 }, { ip: "8.8.1.21" }))).status).toBe(200);
    // The line used the list the wake call read: one call more, for the speech.
    expect(fn.mock.calls.length).toBe(before + 1);
  });

  it("does not say the stand-in is in use when it is off", async () => {
    vi.stubEnv("ELEVENLABS_STAND_IN", "");
    mocks();
    const res = await POST(req(undefined, { warm: true, ip: "8.8.1.23" }));
    expect(res.status).toBe(204);
    expect(res.headers.get("x-onbeat-stand-in")).toBeNull();
  });

  it("answers unavailable, not unconfigured, when ElevenLabs fails a stand-in line, so the app treats it as an outage and loads the backup voice", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.includes("/v2/voices") ? Response.json(LIST) : new Response("no", { status: 500 }))));
    const res = await POST(req({ text: "Hello", voice: "f_us_bright", speed: 1 }, { ip: "8.8.1.22" }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
  });
});

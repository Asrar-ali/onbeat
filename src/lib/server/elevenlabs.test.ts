// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import {
  elevenLabsOn,
  elevenVoiceId,
  isServedVoice,
  listVoices,
  resetVoiceCache,
  standInActive,
  standInEnabled,
  streamSpeech,
} from "./elevenlabs";

const KEY = "test-key-not-real";
const on = { ELEVENLABS_API_KEY: KEY };
const asFetch = (f: unknown) => f as typeof fetch;

describe("elevenLabsOn", () => {
  it("needs the key, and the switch and private mode keep it off", () => {
    expect(elevenLabsOn({})).toBe(false);
    expect(elevenLabsOn(on)).toBe(true);
    expect(elevenLabsOn({ ...on, ELEVENLABS_DISABLED: "1" })).toBe(false);
    expect(elevenLabsOn({ ...on, ROUTER_PRIVATE_MODE: "1" })).toBe(false);
  });
});

describe("elevenVoiceId", () => {
  it("reads an eleven: voice and refuses anything that could change the path", () => {
    expect(elevenVoiceId("eleven:21m00Tcm4TlvDq8ikWAM")).toBe(
      "21m00Tcm4TlvDq8ikWAM",
    );
    expect(elevenVoiceId("f_us_bright")).toBeNull();
    expect(elevenVoiceId("eleven:../x")).toBeNull();
    expect(elevenVoiceId("eleven:")).toBeNull();
  });
});

describe("streamSpeech", () => {
  it("posts to the stream endpoint with the key in a header and the low-latency model", async () => {
    const fetchImpl = vi.fn(async () => new Response("audio", { status: 200 }));
    const res = await streamSpeech({
      voiceId: "abcdefgh12345678",
      text: "Hi",
      speed: 1.15,
      env: on,
      fetchImpl: asFetch(fetchImpl),
    });
    expect(res?.headers.get("content-type")).toBe("audio/mpeg");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(
      "https://api.elevenlabs.io/v1/text-to-speech/abcdefgh12345678/stream?output_format=mp3_44100_64",
    );
    expect((init.headers as Record<string, string>)["xi-api-key"]).toBe(KEY);
    expect(url).not.toContain(KEY);
    expect(JSON.parse(init.body as string)).toEqual({
      text: "Hi",
      model_id: "eleven_flash_v2_5",
      voice_settings: { speed: 1.15 },
    });
  });

  it("asks for Opus (Ogg) when the browser did, and MP3 for MP3 and WAV", async () => {
    for (const [format, param, type] of [
      ["opus", "opus_48000_32", "audio/ogg"],
      ["mp3", "mp3_44100_64", "audio/mpeg"],
      ["wav", "mp3_44100_64", "audio/mpeg"],
      [undefined, "mp3_44100_64", "audio/mpeg"],
    ] as const) {
      const fetchImpl = vi.fn(
        async () => new Response("audio", { status: 200 }),
      );
      const res = await streamSpeech({
        voiceId: "abcdefgh12345678",
        text: "Hi",
        speed: 1,
        format,
        env: on,
        fetchImpl: asFetch(fetchImpl),
      });
      expect((fetchImpl.mock.calls[0] as unknown as [string])[0]).toContain(
        `output_format=${param}`,
      );
      expect(res?.headers.get("content-type")).toBe(type);
    }
  });

  it("returns null on an error status, a network error or when it is off", async () => {
    const bad = async () => new Response("no", { status: 401 });
    const down = async () => {
      throw new Error("down");
    };
    expect(
      await streamSpeech({
        voiceId: "abcdefgh12345678",
        text: "Hi",
        speed: 1,
        env: on,
        fetchImpl: asFetch(bad),
      }),
    ).toBeNull();
    expect(
      await streamSpeech({
        voiceId: "abcdefgh12345678",
        text: "Hi",
        speed: 1,
        env: on,
        fetchImpl: asFetch(down),
      }),
    ).toBeNull();
    const never = vi.fn();
    expect(
      await streamSpeech({
        voiceId: "abcdefgh12345678",
        text: "Hi",
        speed: 1,
        env: {},
        fetchImpl: asFetch(never),
      }),
    ).toBeNull();
    expect(never).not.toHaveBeenCalled();
  });
});

describe("listVoices", () => {
  const body = {
    voices: [
      { voice_id: "v1abcdefgh", name: "Sam", category: "cloned", extra: "x" },
      { voice_id: "v2abcdefgh", name: "Rachel", category: "premade" },
      { voice_id: "v3abcdefgh", name: "Pro", category: "professional" },
      { voice_id: "v4abcdefgh", name: "Made up", category: "generated" },
      { name: "bad" },
    ],
    has_more: false,
  };
  const ok = () => asFetch(vi.fn(async () => Response.json(body)));

  it("lists only premade voices: professional, cloned and generated voices are never offered by default", async () => {
    resetVoiceCache();
    expect(
      await listVoices({ env: on, fetchImpl: ok(), now: () => 1000 }),
    ).toEqual([{ id: "v2abcdefgh", name: "Rachel", category: "premade" }]);
  });

  it("adds a professional, cloned or generated voice only when its id is in ELEVENLABS_VOICE_IDS", async () => {
    resetVoiceCache();
    const env = { ...on, ELEVENLABS_VOICE_IDS: " v1abcdefgh , v3abcdefgh , nothere12345 " };
    const voices = await listVoices({ env, fetchImpl: ok(), now: () => 1000 });
    expect(voices?.map((v) => [v.id, v.category])).toEqual([
      ["v1abcdefgh", "cloned"],
      ["v2abcdefgh", "premade"],
      ["v3abcdefgh", "professional"],
    ]);
  });

  it("caches the answer for 10 minutes and shares one request between callers at once", async () => {
    resetVoiceCache();
    const fetchImpl = vi.fn(async () => Response.json(body));
    const f = asFetch(fetchImpl);
    await Promise.all([
      listVoices({ env: on, fetchImpl: f, now: () => 1000 }),
      listVoices({ env: on, fetchImpl: f, now: () => 1000 }),
    ]);
    await listVoices({ env: on, fetchImpl: f, now: () => 2000 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toContain("https://api.elevenlabs.io/v2/voices");
    expect((init.headers as Record<string, string>)["xi-api-key"]).toBe(KEY);
    await listVoices({ env: on, fetchImpl: f, now: () => 1000 + 11 * 60_000 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("returns null when off or failing, and remembers a failure for a minute", async () => {
    resetVoiceCache();
    expect(
      await listVoices({ env: {}, fetchImpl: asFetch(vi.fn()) }),
    ).toBeNull();
    const fail = vi.fn(async () => new Response("", { status: 500 }));
    expect(
      await listVoices({ env: on, fetchImpl: asFetch(fail), now: () => 1000 }),
    ).toBeNull();
    expect(
      await listVoices({
        env: on,
        fetchImpl: asFetch(fail),
        now: () => 30_000,
      }),
    ).toBeNull();
    expect(fail).toHaveBeenCalledTimes(1);
    expect(
      await listVoices({
        env: on,
        fetchImpl: asFetch(fail),
        now: () => 62_000,
      }),
    ).toBeNull();
    expect(fail).toHaveBeenCalledTimes(2);
  });
});

describe("isServedVoice", () => {
  const body = {
    voices: [
      { voice_id: "v1abcdefgh", name: "Sam", category: "cloned" },
      { voice_id: "v2abcdefgh", name: "Rachel", category: "premade" },
    ],
  };
  it("is true only for a voice the list serves", async () => {
    resetVoiceCache();
    const f = asFetch(vi.fn(async () => Response.json(body)));
    expect(await isServedVoice("v2abcdefgh", { env: on, fetchImpl: f })).toBe(
      true,
    );
    expect(await isServedVoice("v1abcdefgh", { env: on, fetchImpl: f })).toBe(
      false,
    );
    expect(
      await isServedVoice("v1abcdefgh", {
        env: { ...on, ELEVENLABS_VOICE_IDS: "v1abcdefgh" },
        fetchImpl: f,
      }),
    ).toBe(true);
    expect(await isServedVoice("unknownid123", { env: on, fetchImpl: f })).toBe(
      false,
    );
  });
});

describe("the stand-in", () => {
  const MODAL = { MODAL_SPEAK_URL: "https://x.modal.run", MODAL_TOKEN_ID: "id", MODAL_TOKEN_SECRET: "secret" };
  const list = { voices: [{ voice_id: "rachelvoice01", name: "Rachel", category: "premade", labels: { gender: "female", accent: "american" } }] };

  it("is enabled only by the operator's setting, with ElevenLabs on and no OnBeat voice server", () => {
    expect(standInEnabled(on)).toBe(false);
    expect(standInEnabled({ ...on, ELEVENLABS_STAND_IN: "1" })).toBe(true);
    expect(standInEnabled({ ELEVENLABS_STAND_IN: "1" })).toBe(false);
    expect(standInEnabled({ ...on, ELEVENLABS_STAND_IN: "1", ELEVENLABS_DISABLED: "1" })).toBe(false);
    expect(standInEnabled({ ...on, ELEVENLABS_STAND_IN: "1", ...MODAL })).toBe(false);
    // A half-set Modal is not a voice server.
    expect(standInEnabled({ ...on, ELEVENLABS_STAND_IN: "1", MODAL_SPEAK_URL: "https://x" })).toBe(true);
  });

  it("is active only when the account serves a voice to speak with", async () => {
    resetVoiceCache();
    const env = { ...on, ELEVENLABS_STAND_IN: "1" };
    expect(await standInActive({ env, fetchImpl: asFetch(vi.fn(async () => Response.json(list))) })).toBe(true);
    resetVoiceCache();
    expect(await standInActive({ env, fetchImpl: asFetch(vi.fn(async () => Response.json({ voices: [] }))) })).toBe(false);
    resetVoiceCache();
    expect(await standInActive({ env, fetchImpl: asFetch(vi.fn(async () => new Response("no", { status: 500 }))) })).toBe(false);
    resetVoiceCache();
    const never = vi.fn();
    expect(await standInActive({ env: on, fetchImpl: asFetch(never) })).toBe(false);
    expect(never).not.toHaveBeenCalled();
  });
});

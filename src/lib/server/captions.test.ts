// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { activeCaptionService, captionService, scribeTranscribe, stripAudioEvents } from "./captions";

const EL = { ELEVENLABS_API_KEY: "xi-key" };
const CF = { CLOUDFLARE_ACCOUNT_ID: "acct", CLOUDFLARE_API_TOKEN: "token" };

describe("captionService", () => {
  it("prefers ElevenLabs when its key is set", () => {
    expect(captionService(EL)).toBe("elevenlabs");
    expect(captionService({ ...EL, ...CF })).toBe("elevenlabs");
  });

  it("falls back to Deepgram when ElevenLabs is off, switched off for captions, or private mode is on", () => {
    expect(captionService({ ...EL, ...CF, ELEVENLABS_DISABLED: "1" })).toBe("deepgram");
    expect(captionService({ ...EL, ...CF, ELEVENLABS_CAPTIONS: "0" })).toBe("deepgram");
    expect(captionService({ ...EL, ...CF, ROUTER_PRIVATE_MODE: "1" })).toBe("deepgram");
    expect(captionService({ ...EL, ELEVENLABS_CAPTIONS: "1" })).toBe("elevenlabs");
  });

  it("is Deepgram with both Cloudflare values, and none otherwise", () => {
    expect(captionService(CF)).toBe("deepgram");
    expect(captionService({ CLOUDFLARE_ACCOUNT_ID: "acct" })).toBeNull();
    expect(captionService({ CLOUDFLARE_API_TOKEN: "token" })).toBeNull();
    expect(captionService({})).toBeNull();
    expect(captionService({ ...EL, ELEVENLABS_DISABLED: "1" })).toBeNull();
    expect(captionService({ ...EL, ELEVENLABS_CAPTIONS: "0" })).toBeNull();
  });

  it("activeCaptionService is none when captions are switched off or in private mode", () => {
    expect(activeCaptionService({ ...EL, ...CF })).toBe("elevenlabs");
    expect(activeCaptionService({ ...EL, ...CF, TRANSCRIBE_DISABLED: "1" })).toBeNull();
    expect(activeCaptionService({ ...EL, ...CF, ROUTER_PRIVATE_MODE: "1" })).toBeNull();
  });
});

describe("stripAudioEvents", () => {
  it("removes bracketed and parenthesised sound labels and tidies the spaces", () => {
    expect(stripAudioEvents("(laughter) Hello there.")).toBe("Hello there.");
    expect(stripAudioEvents("Well [music] okay (applause) then")).toBe("Well okay then");
    expect(stripAudioEvents("  Yes , sure [noise] .  ")).toBe("Yes, sure.");
    expect(stripAudioEvents("[music]")).toBe("");
    expect(stripAudioEvents("Plain words stay.")).toBe("Plain words stay.");
  });
});

describe("scribeTranscribe", () => {
  const audio = new Uint8Array([82, 73, 70, 70, 1, 2, 3]);

  it("posts the WAV as multipart with the key in a header and returns the cleaned text", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ text: " (laughter) What size would you like? ", language_code: "en" }));
    const text = await scribeTranscribe(audio, { env: EL, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(text).toBe("What size would you like?");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.elevenlabs.io/v1/speech-to-text");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["xi-api-key"]).toBe("xi-key");
    const form = init.body as FormData;
    expect(form.get("model_id")).toBe("scribe_v2");
    expect(form.get("language_code")).toBe("en");
    expect(form.get("tag_audio_events")).toBe("false");
    const file = form.get("file") as File;
    expect(file.type).toBe("audio/wav");
    expect(file.name).toBe("line.wav");
    expect(file.size).toBe(audio.byteLength);
  });

  it("takes the model from ELEVENLABS_STT_MODEL", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ text: "hi" }));
    await scribeTranscribe(audio, { env: { ...EL, ELEVENLABS_STT_MODEL: "scribe_v1" }, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData).get("model_id")).toBe("scribe_v1");
  });

  it("is null on a refusal, a failure, a reply without text, or no key", async () => {
    const fail = (impl: () => Promise<Response>) => scribeTranscribe(audio, { env: EL, fetchImpl: vi.fn(impl) as unknown as typeof fetch });
    expect(await fail(async () => new Response("no", { status: 429 }))).toBeNull();
    expect(await fail(async () => { throw new TypeError("network"); })).toBeNull();
    expect(await fail(async () => Response.json({ nope: 1 }))).toBeNull();
    expect(await scribeTranscribe(audio, { env: {}, fetchImpl: vi.fn() as unknown as typeof fetch })).toBeNull();
  });
});

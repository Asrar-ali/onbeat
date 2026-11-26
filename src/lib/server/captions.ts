import { elevenLabsOn } from "./elevenlabs";

/**
 * Clearer captions, server side. The caption service is ElevenLabs Scribe when it is on, else Deepgram Nova-3 on
 * Cloudflare Workers AI when those keys are set, else none (the browser keeps its own captions). Keys only ever go in
 * headers. Nothing here logs; a failure returns null so the caller can try the next service or keep the browser's text.
 */
type Env = Record<string, string | undefined>;

export type CaptionService = "elevenlabs" | "deepgram";

const SCRIBE_URL = "https://api.elevenlabs.io/v1/speech-to-text";
const DEFAULT_SCRIBE_MODEL = "scribe_v2";

/** Cloudflare (Deepgram) keys are set. Private mode and the switches are the callers' checks. */
export function deepgramConfigured(env: Env = process.env): boolean {
  return Boolean(env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN);
}

/**
 * Which service answers captions on this server, or null. ElevenLabs needs its key, no ELEVENLABS_DISABLED, no private
 * mode (all in `elevenLabsOn`) and ELEVENLABS_CAPTIONS not "0".
 */
export function captionService(env: Env = process.env): CaptionService | null {
  if (elevenLabsOn(env) && env.ELEVENLABS_CAPTIONS !== "0") return "elevenlabs";
  return deepgramConfigured(env) ? "deepgram" : null;
}

/** The service captions use on this server, or null when captions are switched off here (TRANSCRIBE_DISABLED, private mode) or nothing is set up. */
export function activeCaptionService(env: Env = process.env): CaptionService | null {
  if (env.TRANSCRIBE_DISABLED === "1" || env.ROUTER_PRIVATE_MODE === "1") return null;
  return captionService(env);
}

/** "(laughter)", "[music]" and the like: sound labels, not words. */
const AUDIO_EVENT = /\([^()]*\)|\[[^[\]]*\]/g;

/** Takes any leftover sound labels out of a transcript and tidies the spaces. */
export function stripAudioEvents(text: string): string {
  return text.replace(AUDIO_EVENT, " ").replace(/\s+/g, " ").replace(/\s+([,.?!;:])/g, "$1").trim();
}

/** One line of speech (WAV) through ElevenLabs Scribe: its text, or null when it fails or does not answer. */
export async function scribeTranscribe(
  audio: Uint8Array,
  opts: { env?: Env; fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<string | null> {
  const env = opts.env ?? process.env;
  const key = env.ELEVENLABS_API_KEY;
  if (!key) return null;
  const fetchImpl = opts.fetchImpl ?? fetch;
  try {
    const form = new FormData();
    form.append("file", new Blob([audio as BlobPart], { type: "audio/wav" }), "line.wav");
    form.append("model_id", env.ELEVENLABS_STT_MODEL || DEFAULT_SCRIBE_MODEL);
    form.append("language_code", "en");
    form.append("tag_audio_events", "false");
    const res = await fetchImpl(SCRIBE_URL, {
      method: "POST",
      headers: { "xi-api-key": key },
      body: form,
      ...(opts.timeoutMs ? { signal: AbortSignal.timeout(opts.timeoutMs) } : {}),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { text?: unknown };
    return typeof body.text === "string" ? stripAudioEvents(body.text) : null;
  } catch {
    return null;
  }
}

/** One line of speech (WAV) through Deepgram Nova-3 on Cloudflare Workers AI: its text, or null on any failure. */
export async function deepgramTranscribe(
  audio: Uint8Array,
  opts: { env?: Env; fetchImpl?: typeof fetch; timeoutMs: number },
): Promise<string | null> {
  const env = opts.env ?? process.env;
  const account = env.CLOUDFLARE_ACCOUNT_ID;
  const token = env.CLOUDFLARE_API_TOKEN;
  if (!account || !token) return null;
  const fetchImpl = opts.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/deepgram/nova-3?smart_format=true&language=en`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "audio/wav" },
      body: audio as BodyInit,
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
    // Rate limits and quota ("daily free allocation") come back as 429; either way the caller moves on.
    if (!res.ok) return null;
    const body = (await res.json()) as { result?: { results?: { channels?: { alternatives?: { transcript?: string }[] }[] } } };
    return (body.result?.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? "").trim();
  } catch {
    return null;
  }
}

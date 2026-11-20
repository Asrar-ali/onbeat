import { elevenLabsOn, elevenVoiceId, isServedVoice, listVoices, standInActive, standInEnabled, standInVoice, streamSpeech } from "@/lib/server/elevenlabs";
import { clientIp, isSameOrigin, json } from "@/lib/server/guard";
import { createRateLimiter } from "@/lib/server/rate-limit";
import { VOICE_IDS } from "@/lib/voice/choices";

const MAX_TEXT = 300;
const SPEEDS = new Set([0.85, 1, 1.15]);
// Ogg Opus and MP3 are a fraction of a WAV's size. The voice server writes WAV unless asked.
const FORMATS = new Set(["opus", "mp3", "wav"]);
const AUDIO_TYPES = new Set(["audio/ogg", "audio/mpeg", "audio/wav"]);
// A line on an awake server takes 1 to 2 s.
const TIMEOUT_MS = 25_000;
// A cold start with the GPU snapshot is about 11 s, 21 s at worst so far. A wake call that times
// out marks the voice down for a minute, so it gets more room than a line.
const WAKE_TIMEOUT_MS = 55_000;
export const maxDuration = 60;
/** The OnBeat voice that speaks when an ElevenLabs line cannot and the app sent none. */
const DEFAULT_FALLBACK = "f_us_bright";
// Three replies per turn of the other person plus what the user says.
const lines = createRateLimiter({ limit: 90, windowMs: 60_000 });
const wakes = createRateLimiter({ limit: 10, windowMs: 60_000 });

function modalHeaders(id: string, secret: string) {
  return { "Modal-Key": id, "Modal-Secret": secret, "content-type": "application/json" };
}

/**
 * Spoken lines: text to the Chatterbox voice server on Modal, which returns a clip in the format
 * asked for (`format`: opus, mp3 or wav; WAV when not asked, and from a server that doesn't know the
 * option yet). The Modal token stays on the server, so only OnBeat can spend the voice credit.
 * A `voice` of "eleven:<id>" is the person's ElevenLabs voice: it streams from ElevenLabs when that is on
 * (key set, not switched off, not private mode), otherwise, or if it fails, the line is spoken in the
 * OnBeat voice named by `fallback`. Nothing is stored or logged.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  const warm = new URL(request.url).searchParams.get("warm") === "1";
  if (!(warm ? wakes : lines).check(clientIp(request))) return json({ error: "rate_limited" }, 429);

  const base = process.env.MODAL_SPEAK_URL;
  const id = process.env.MODAL_TOKEN_ID;
  const secret = process.env.MODAL_TOKEN_SECRET;
  const modalSet = Boolean(base && id && secret);

  if (warm) {
    // Not set up: the app tells this apart from a failing service ("unconfigured"), so no backup voice is downloaded for it.
    // It is not an error, only a fact: a 200 (not a 503), so a probe on every first load leaves nothing red in the browser's console.
    // The answer says only that, never which setting is missing. Lines that need the voice server still get a 503 (below).
    // With only ElevenLabs set up there is nothing to wake, and lines go on.
    if (!modalSet) {
      if (!elevenLabsOn()) return json({ status: "unconfigured" }, 200);
      // Reads the voice list now (it is kept for 10 minutes), so the first line does not pay for it. A failure here is not one for the call.
      await listVoices().catch(() => null);
      // Says whether an OnBeat voice is spoken by ElevenLabs here, so the app can say where lines go. A yes or no, nothing secret.
      const standIn = await standInActive().catch(() => false);
      return new Response(null, { status: 204, headers: { "cache-control": "no-store", ...(standIn ? { "x-onbeat-stand-in": "1" } : {}) } });
    }
    try {
      const res = await fetch(`${base}/warm`, { method: "POST", headers: modalHeaders(id!, secret!), signal: AbortSignal.timeout(WAKE_TIMEOUT_MS) });
      return res.ok ? new Response(null, { status: 204, headers: { "cache-control": "no-store" } }) : json({ error: "unavailable" }, 503);
    } catch {
      return json({ error: "unavailable" }, 503);
    }
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return modalSet || elevenLabsOn() ? json({ error: "invalid_request" }, 400) : json({ error: "unconfigured" }, 503);
  }
  const { text, voice, speed, format, fallback } = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const line = typeof text === "string" ? text.trim() : "";
  const eleven = elevenVoiceId(voice);
  if (!line || line.length > MAX_TEXT || typeof voice !== "string" || !(eleven || VOICE_IDS.includes(voice)) || typeof speed !== "number" || !SPEEDS.has(speed))
    return json({ error: "invalid_request" }, 400);
  if (format !== undefined && (typeof format !== "string" || !FORMATS.has(format))) return json({ error: "invalid_request" }, 400);
  if (fallback !== undefined && (typeof fallback !== "string" || !VOICE_IDS.includes(fallback))) return json({ error: "invalid_request" }, 400);

  // The person's ElevenLabs voice. This request is already counted against the speak quota and daily cap.
  // Only a voice the list serves (stock voices, or one the operator named in ELEVENLABS_VOICE_IDS) is ever spoken; any other id takes the OnBeat voice.
  if (eleven && (await isServedVoice(eleven))) {
    const clip = await streamSpeech({ voiceId: eleven, text: line, speed, format: typeof format === "string" ? format : undefined, signal: request.signal });
    if (clip) return clip;
  }
  // No OnBeat voice server, but ElevenLabs is on and the operator opted in (ELEVENLABS_STAND_IN=1): an OnBeat voice is
  // spoken by a stock ElevenLabs voice, so the default choice is not left to the slow in-browser backup voice. Opt-in,
  // and the app says so: /api/voices reports `standIn`, which the privacy copy in Settings, the first-Listen sheet and the privacy page reads.
  const standIn = !eleven && standInEnabled();
  if (standIn) {
    const stand = await standInVoice(voice as string);
    if (stand) {
      const clip = await streamSpeech({ voiceId: stand, text: line, speed, format: typeof format === "string" ? format : undefined, signal: request.signal });
      if (clip) return clip;
    }
  }
  if (!modalSet) return json({ error: (eleven && elevenLabsOn()) || standIn ? "unavailable" : "unconfigured" }, 503);
  const spoken = eleven ? ((fallback as string | undefined) ?? DEFAULT_FALLBACK) : voice;

  try {
    // The browser gives up on a line after its own wait; stop waiting for it here too.
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(TIMEOUT_MS)]);
    const res = await fetch(`${base}/speak`, { method: "POST", headers: modalHeaders(id!, secret!), body: JSON.stringify({ text: line, voice: spoken, speed, ...(format ? { format } : {}) }), signal });
    if (!res.ok) return json({ error: "unavailable" }, 503);
    // What the voice server made, named by its own Content-Type (a server from before formats sends WAV).
    const made = res.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
    return new Response(await res.arrayBuffer(), { status: 200, headers: { "content-type": AUDIO_TYPES.has(made) ? made : "audio/wav", "cache-control": "no-store" } });
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}

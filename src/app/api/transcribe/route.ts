import { activeCaptionService, captionService, deepgramConfigured, deepgramTranscribe, scribeTranscribe, type CaptionService } from "@/lib/server/captions";
import { clientIp, isSameOrigin, json } from "@/lib/server/guard";
import { createRateLimiter } from "@/lib/server/rate-limit";

/** A 30 s turn (the segmenter's longest) is about 960 KB as 16 kHz 16-bit WAV. */
const MAX_BYTES = 1_200_000;
/** The whole wait for a caption. The browser's own caption is already on screen, so this only delays the correction. */
const BUDGET_MS = 4200;
const ELEVENLABS_MS = 3500;
/** Not worth starting the backup with less than this left. */
const MIN_BACKUP_MS = 800;
// A conversation ends a turn every few seconds at most; this leaves room for a fast talker.
const limiter = createRateLimiter({ limit: 60, windowMs: 60_000 });
const infoLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 });

/**
 * Which caption service this server uses, as a name and nothing else about it (no key, no model). It costs no quota:
 * the app asks once so its words can name the service. Null when captions are off here.
 */
export async function GET(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  if (!infoLimiter.check(clientIp(request))) return json({ error: "rate_limited" }, 429);
  return json({ service: activeCaptionService() }, 200);
}

/**
 * Cloud captions: one finished turn of the other person's speech, as WAV, to ElevenLabs Scribe, or, when that is not
 * set up or fails, Deepgram Nova-3 on Cloudflare Workers AI. Only used when the user turns on "Clearer captions".
 * The answer says which service gave the text. Audio and text are never stored or logged.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  if (!limiter.check(clientIp(request))) return json({ error: "rate_limited" }, 429);
  if (Number(request.headers.get("content-length")) > MAX_BYTES) return json({ error: "too_large" }, 413);

  const audio = new Uint8Array(await request.arrayBuffer());
  if (audio.byteLength > MAX_BYTES) return json({ error: "too_large" }, 413);
  if (audio.byteLength < 44 || new TextDecoder().decode(audio.subarray(0, 4)) !== "RIFF") return json({ error: "invalid_request" }, 400);

  const service = captionService();
  if (!service) return json({ error: "unavailable" }, 503);

  const started = Date.now();
  const answer = (text: string, by: CaptionService) =>
    Response.json({ text }, { status: 200, headers: { "cache-control": "no-store", "x-onbeat-captions": by } });

  if (service === "elevenlabs") {
    const text = await scribeTranscribe(audio, { timeoutMs: ELEVENLABS_MS });
    if (text !== null) return answer(text, "elevenlabs");
    // The backup runs only if Cloudflare is set up and there is time left to use it.
    const left = BUDGET_MS - (Date.now() - started);
    if (!deepgramConfigured() || left < MIN_BACKUP_MS) return json({ error: "unavailable" }, 503);
    const backup = await deepgramTranscribe(audio, { timeoutMs: left });
    return backup !== null ? answer(backup, "deepgram") : json({ error: "unavailable" }, 503);
  }

  const text = await deepgramTranscribe(audio, { timeoutMs: BUDGET_MS });
  return text !== null ? answer(text, "deepgram") : json({ error: "unavailable" }, 503);
}

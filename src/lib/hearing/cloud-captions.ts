import { refusalOf } from "@/lib/limit-messages";
import { fetchWithSession } from "@/lib/session-client";
import { noteCaptionHeader } from "./caption-service";
import { SAMPLE_RATE } from "./audio";
import { encodeWav } from "./wav";

export interface CloudCaptionOptions {
  /** Read at every turn, so turning the setting off takes effect at once. */
  enabled: () => boolean;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** How long a turn waits for the cloud before the in-browser text is used. The server gives the service about 4.2 s; the correction is not blocking, so the wait only delays it. */
  timeoutMs?: number;
  /** After a failure, turns skip the cloud for this long instead of each paying the wait. */
  cooldownMs?: number;
}

/** After a daily cap or a switch-off, ask again after this long. */
const OFF_COOLDOWN_MS = 30 * 60_000;

/**
 * Sends each finished turn to /api/transcribe (ElevenLabs Scribe, or Deepgram Nova-3 as backup) and returns its
 * text, or null so the in-browser caption is kept: when the setting is off, the
 * service fails, is rate-limited or doesn't answer in time.
 */
export function createCloudCaptions(opts: CloudCaptionOptions): (audio: Float32Array) => Promise<string | null> {
  const now = opts.now ?? Date.now;
  const timeoutMs = opts.timeoutMs ?? 4500;
  const cooldownMs = opts.cooldownMs ?? 60_000;
  let resumeAt = 0;

  return async (audio) => {
    if (!opts.enabled() || now() < resumeAt) return null;
    try {
      const res = await fetchWithSession(
        "/api/transcribe",
        { method: "POST", headers: { "content-type": "audio/wav" }, body: encodeWav(audio, SAMPLE_RATE) as BodyInit, signal: AbortSignal.timeout(timeoutMs) },
        opts.fetchImpl,
      );
      if (!res.ok) {
        // The day's allowance is used or the service is off: the in-browser caption keeps working, so stay quiet and don't ask again for a while.
        const refusal = await refusalOf(res);
        if (refusal === "daily_cap" || refusal === "paused") {
          resumeAt = now() + OFF_COOLDOWN_MS;
          return null;
        }
        throw new Error(`transcribe ${res.status}`);
      }
      noteCaptionHeader(res);
      const { text } = (await res.json()) as { text?: unknown };
      return typeof text === "string" ? text.trim() : null;
    } catch {
      resumeAt = now() + cooldownMs;
      return null;
    }
  };
}

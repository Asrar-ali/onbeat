import { clientIp, isSameOrigin, json } from "@/lib/server/guard";
import { elevenLabsOn, listVoices } from "@/lib/server/elevenlabs";
import { createRateLimiter } from "@/lib/server/rate-limit";

const limiter = createRateLimiter({ limit: 10, windowMs: 60_000 });

/**
 * The operator's ElevenLabs voices (name, id, category such as "cloned") for the voice picker. The key
 * stays on the server and the list is cached there. Without a key, or switched off, the app hides the picker.
 */
export async function GET(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  if (!limiter.check(clientIp(request)))
    return json({ error: "rate_limited" }, 429);
  if (!elevenLabsOn()) return json({ error: "unconfigured" }, 503);
  const voices = await listVoices();
  if (!voices) return json({ error: "unavailable" }, 503);
  return json({ voices }, 200);
}

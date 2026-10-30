import { clientIp, isSameOrigin, json } from "@/lib/server/guard";
import { createRateLimiter } from "@/lib/server/rate-limit";
import { warmLocalModel } from "@/harness/router/warm";

const limiter = createRateLimiter({ limit: 10, windowMs: 60_000 });

/**
 * Wakes the local model when the app opens, so the first reply does not wait for it to load. The
 * request carries no text and the answer is always 204 at once; the load carries on in the background.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  if (!limiter.check(clientIp(request))) return json({ error: "rate_limited" }, 429);
  warmLocalModel();
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

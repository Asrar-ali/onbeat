import { unavailable } from "@/lib/server/unavailable";
import { expandKeywords } from "@/harness/keywords/expand";
import { KEYWORDS_BODY_MAX, KeywordsRequestSchema, type KeywordsResponse } from "@/harness/keywords/protocol";
import { clientIp, isSameOrigin, json } from "@/lib/server/guard";
import { AllProvidersFailedError, createCooldown } from "@/lib/server/providers";
import { createRateLimiter } from "@/lib/server/rate-limit";

const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
// Remembers which provider answered 429 so the next requests skip it until it recovers.
const cooldown = createCooldown();

/**
 * Sentences from a few of the person's own words. The proxy has already checked the session, the
 * quota and the kill switch. Nothing in the request or the answer is logged or stored. An empty
 * list is a valid answer: the client then offers the words as they are.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  if (!limiter.check(clientIp(request))) return json({ error: "rate_limited" }, 429);

  const raw = await request.text();
  if (raw.length > KEYWORDS_BODY_MAX) return json({ error: "too_large" }, 413);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return json({ error: "invalid_request" }, 400);
  }
  const parsed = KeywordsRequestSchema.safeParse(data);
  if (!parsed.success) return json({ error: "invalid_request" }, 400);

  try {
    const sentences = await expandKeywords(parsed.data, { cooldown, signal: request.signal });
    return json({ sentences } satisfies KeywordsResponse, 200);
  } catch (err) {
    if (err instanceof AllProvidersFailedError) return unavailable(err);
    throw err;
  }
}

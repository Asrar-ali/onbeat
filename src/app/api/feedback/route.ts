import { FeedbackSchema } from "@/lib/feedback/protocol";
import { clientIp, isSameOrigin, json } from "@/lib/server/guard";
import { createRateLimiter } from "@/lib/server/rate-limit";

/** 2000 characters of message and a short category and version fit well under this. */
const BODY_MAX = 8_000;
const WEBHOOK_TIMEOUT_MS = 5_000;
const limiter = createRateLimiter({ limit: 5, windowMs: 60_000 });

/**
 * Feedback the person chose to write. The body is exactly {message, category, appVersion}; a body
 * with anything else is refused, so nothing from a conversation can ride along. With
 * FEEDBACK_WEBHOOK_URL set, those three fields are passed on to it. Without one the answer is 204
 * and the page opens the person's own email to FEEDBACK_EMAIL (sent here in a header), so OnBeat
 * itself sends nothing. The message is never logged or stored.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  if (!limiter.check(clientIp(request))) return json({ error: "rate_limited" }, 429);
  if (Number(request.headers.get("content-length")) > BODY_MAX) return json({ error: "too_large" }, 413);

  const raw = await request.text();
  if (raw.length > BODY_MAX) return json({ error: "too_large" }, 413);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return json({ error: "invalid_request" }, 400);
  }
  const parsed = FeedbackSchema.safeParse(data);
  if (!parsed.success) return json({ error: "invalid_request" }, 400);

  const webhook = process.env.FEEDBACK_WEBHOOK_URL?.trim();
  if (webhook) {
    try {
      const res = await fetch(webhook, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(parsed.data),
        signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      });
      return res.ok ? json({ ok: true }, 200) : json({ error: "unavailable" }, 502);
    } catch {
      return json({ error: "unavailable" }, 502);
    }
  }

  const headers: Record<string, string> = { "cache-control": "no-store" };
  const email = process.env.FEEDBACK_EMAIL?.trim();
  if (email) headers["x-feedback-email"] = email;
  return new Response(null, { status: 204, headers });
}

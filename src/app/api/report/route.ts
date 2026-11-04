import { after } from "next/server";
import { readBounded } from "@/harness/partner/auth";
import { forwardToSentry } from "@/lib/monitoring/sentry";
import { reportLine, sanitizeReport } from "@/lib/monitoring/scrub";
import { clientIp, isSameOrigin, json } from "@/lib/server/guard";
import { createRateLimiter } from "@/lib/server/rate-limit";

const limiter = createRateLimiter({ limit: 20, windowMs: 60_000 });

/** A report is a name, a short message, ten frames and two short strings. */
const BODY_MAX = 8_000;

/**
 * Where the app tells the server that something broke on the device. A report holds no content: the
 * error's name, its message with quotes, emails, phone numbers and digit runs taken out, the stack as
 * file:line, the page path and the app's version (see scrub.ts). The app scrubs before sending and
 * this route scrubs again, so a report from anywhere else is held to the same rules.
 *
 * It is behind the session cookie like every route. The scrubbed report is written to the server log
 * as one line with the prefix "[onbeat-report]": the one place a client error is logged, and the
 * no-logging test allows exactly that call here and nothing else. If SENTRY_DSN is set the same
 * scrubbed report is also sent to Sentry, after the answer. The answer is 204 and carries nothing back.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  if (!limiter.check(clientIp(request))) return json({ error: "rate_limited" }, 429);
  const raw = await readBounded(request, BODY_MAX);
  if (raw === null) return json({ error: "too_large" }, 413);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return json({ error: "invalid_request" }, 400);
  }
  const report = sanitizeReport(data);
  if (!report) return json({ error: "invalid_request" }, 400);
  const line = reportLine(report);
  console.error("[onbeat-report]", line);
  // After the answer goes out: Sentry being slow must not hold the app's request (forwardToSentry is bounded to 2 s and never throws).
  after(() => forwardToSentry(report));
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

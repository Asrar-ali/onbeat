import { ndjsonStream } from "@/harness/agent/events";
import { AgentTurnRequestSchema } from "@/harness/agent/request";
import { runAgentTurn } from "@/harness/agent/runtime";
import { AGENT_LIMITS } from "@/harness/agent/types";
import { clientIp, isSameOrigin, json } from "@/lib/server/guard";
import { chargeAgentStep } from "@/lib/server/quota";
import { createRateLimiter } from "@/lib/server/rate-limit";
import { dailyQuotaKey, readSessionCookie, verifySession } from "@/lib/server/session";

/** The browser gives up on a request after 45 s; the server stops a turn soon after, and the platform at 60 s. */
export const maxDuration = 60;
export const TURN_DEADLINE_MS = 55_000;

// A turn per message, plus one per browser tool or approval: 30 a minute leaves room for both.
const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });

/**
 * One agent turn, streamed as NDJSON events (see src/harness/agent). The proxy has already checked
 * the session, the kill switch (AGENT_DISABLED) and the quotas; the session id is read again here
 * because approvals are signed for it. Nothing in the request or the events is logged or stored.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  const session = verifySession(readSessionCookie(request.headers.get("cookie")));
  if (!session) return json({ error: "session" }, 401);
  if (!limiter.check(clientIp(request))) return json({ error: "rate_limited" }, 429);
  if (Number(request.headers.get("content-length")) > AGENT_LIMITS.bodyBytes) return json({ error: "too_large" }, 413);

  const raw = await request.text();
  if (Buffer.byteLength(raw) > AGENT_LIMITS.bodyBytes) return json({ error: "too_large" }, 413);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return json({ error: "invalid_request" }, 400);
  }
  const parsed = AgentTurnRequestSchema.safeParse(data);
  if (!parsed.success) return json({ error: "invalid_request" }, 400);

  // Approvals are signed for this browser's session and this conversation together.
  const events = runAgentTurn({ ...parsed.data, sessionId: `${session.id}:${parsed.data.sessionId}` }, {
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(TURN_DEADLINE_MS)]),
    // The day's cap counts model steps: a request pays for its first in the guard, and each later one here.
    chargeStep: async () => (await chargeAgentStep(dailyQuotaKey(session))) === "ok",
  });
  return new Response(ndjsonStream(events), {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" },
  });
}

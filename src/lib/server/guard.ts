import { checkQuota, partnerRoomCode, quotaRoute, type QuotaRoute } from "./quota";
import { accessGateOn, dailyQuotaKey, hasAccess, readSessionCookie, refreshSession, sessionCodeLabel, sessionCookie, verifySession } from "./session";
import { logUsage } from "./usage-log";

/**
 * Requests from other sites are refused; a missing Origin (same-origin GET, curl) is allowed.
 * The routes call this for themselves. `guard()` below is stricter and runs in front of them.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!origin || !host) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    // A malformed Origin (e.g. "null") can't be same-origin.
    return false;
  }
}

/** The caller's address for rate limiting, as Vercel passes it. */
export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

export function json(data: unknown, status: number): Response {
  return Response.json(data, { status, headers: { "cache-control": "no-store" } });
}

/** `setCookie` is the session cookie renewed, to add to the route's response. */
export type GuardResult = { ok: true; setCookie?: string } | { ok: false; response: Response };

/** The browser said the request comes from this site: an Origin on our host, or with no Origin, Sec-Fetch-Site: same-origin. */
function fromThisSite(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") === "same-origin";
  const host = request.headers.get("host") ?? new URL(request.url).host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** localhost, 127.0.0.1, ::1 or a *.local name: a voice server on the person's own machine or network. */
function isLocalUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const host = new URL(value).hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".local");
  } catch {
    return false;
  }
}

function paused(route: QuotaRoute, env: NodeJS.ProcessEnv): boolean {
  // Private mode keeps every word on the person's machine or network. Transcription is a cloud service, and the
  // voices are too unless the voice server is local. The app falls back to browser captions and the device voice.
  if (env.ROUTER_PRIVATE_MODE === "1") {
    if (route === "transcribe" || route === "captions-info") return true;
    if ((route === "speak" || route === "speak-warm") && !isLocalUrl(env.MODAL_SPEAK_URL)) return true;
  }
  // Warming the local model and building sentences from keywords are part of making replies, so the replies' switch stops them too.
  if (route === "suggest" || route === "warm" || route === "keywords") return env.SUGGEST_DISABLED === "1";
  if (route === "speak" || route === "speak-warm") return env.SPEAK_DISABLED === "1";
  // ElevenLabs is a cloud voice: its list is off in private mode (the speak route also refuses to call it there) and by its own switch.
  if (route === "voices") return env.ELEVENLABS_DISABLED === "1" || env.ROUTER_PRIVATE_MODE === "1";
  // Reading a letter is the agent's job, so its switch stops it too.
  if (route === "agent" || route === "document") return env.AGENT_DISABLED === "1";
  if (route === "assist") return env.ASSIST_DISABLED === "1";
  // Writing notes from a document is the learning model's job, so its switch stops it too.
  if (route === "learn" || route === "notes-from-document") return env.LEARN_DISABLED === "1";
  if (route === "transcribe") return env.TRANSCRIBE_DISABLED === "1";
  // Asking which caption service is in use: the same switch as the captions themselves (private mode is handled above).
  if (route === "captions-info") return env.TRANSCRIBE_DISABLED === "1" || env.ROUTER_PRIVATE_MODE === "1";
  if (route === "partner" || route === "partner-room") return env.PARTNER_DISABLED === "1";
  return false;
}

/**
 * The checks in front of every /api request, except /api/health (the one public route, which has only its per-address limit), in this order: the request comes from this site
 * (403), it carries a valid unexpired session cookie (401; with ACCESS_CODE set, one that entered the code: 401 `access_code`), the path is a known route (404),
 * it is not switched off (503), and the session is within its per-minute and daily quota (429). The proxy runs it, so the routes
 * need no change. A session with under 3.5 days left comes back with a renewed cookie to send.
 */
export async function guard(request: Request): Promise<GuardResult> {
  // The health page is for uptime monitors: no cookie, no Origin. It is read-only and holds nothing secret
  // (see the route), so it is let in from anywhere at a limit per address.
  if (quotaRoute(new URL(request.url)) === "health") {
    const verdict = await checkQuota("health", clientIp(request));
    return verdict === "ok" ? { ok: true } : { ok: false, response: json({ error: verdict }, 429) };
  }

  if (!fromThisSite(request)) return { ok: false, response: json({ error: "forbidden" }, 403) };

  // The other person's phone in the partner view has no session. It is let in from this site only, at a
  // limit per address; the route checks the room's key and spends the room's own limit on the right ones,
  // so a stranger guessing at a room can't use up the real partner's allowance.
  const roomCode = partnerRoomCode(new URL(request.url));
  if (roomCode !== null) {
    if (paused("partner-room", process.env)) return { ok: false, response: json({ error: "paused" }, 503) };
    const verdict = await checkQuota("partner-ip", clientIp(request));
    return verdict === "ok" ? { ok: true } : { ok: false, response: json({ error: verdict }, 429) };
  }

  // Entering the access code is how a visitor gets a session, so it can't need one. The route limits tries per address and checks the code.
  if (quotaRoute(new URL(request.url)) === "access") return { ok: true };

  const token = readSessionCookie(request.headers.get("cookie"));
  const session = verifySession(token);
  // With an access code set, no session or one that never entered the (current) code is asked for the code.
  if (!session || !hasAccess(session)) return { ok: false, response: json({ error: accessGateOn() ? "access_code" : "session" }, 401) };

  // A path with no quota is not served: a new route stays closed until it is added to quota.ts.
  const route = quotaRoute(new URL(request.url), request.method);
  if (!route) return { ok: false, response: json({ error: "not_found" }, 404) };
  if (paused(route, process.env)) return { ok: false, response: json({ error: "paused" }, 503) };

  // Per-minute limits count the session; the daily caps count the person's code when the session has one.
  const verdict = await checkQuota(route, session.id, { dailyKey: dailyQuotaKey(session) });
  // The quota store is down and this route costs money: it is paused until the store answers.
  if (verdict === "unavailable") return { ok: false, response: json({ error: "paused" }, 503) };
  if (verdict !== "ok") return { ok: false, response: json({ error: verdict }, 429) };

  logUsage(sessionCodeLabel(session), route);
  const renewed = refreshSession(token);
  return renewed ? { ok: true, setCookie: sessionCookie(renewed.token, { secure: process.env.NODE_ENV === "production" }) } : { ok: true };
}

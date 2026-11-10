import { NextResponse, type NextRequest } from "next/server";
import { clientIp, guard } from "@/lib/server/guard";
import { decodedPath } from "@/lib/server/quota";
import { allowNewSession, createSession, readSessionCookie, refreshSession, sessionCookie, sessionSecret, verifySession } from "@/lib/server/session";

/**
 * A browser asking for a page (not a script, an image or a background fetch). A page the service
 * worker forwards with fetch(event.request) arrives with Sec-Fetch-Dest "empty" and a different
 * mode, so what marks a page is the HTML it asks for, and that it isn't for a frame or other embed.
 * A request with no destination (a script's fetch) from another site is not a visit: a cross-site
 * navigation arrives with destination "document", so only a page's own fetch is let in without one.
 * Otherwise any site could spend a visitor's address's allowance of new sessions.
 */
function isPageNavigation(request: NextRequest): boolean {
  if (request.method !== "GET" || !request.headers.get("accept")?.includes("text/html")) return false;
  const dest = request.headers.get("sec-fetch-dest");
  if (request.headers.get("sec-fetch-site") === "cross-site" && (!dest || dest === "empty")) return false;
  return !dest || dest === "document" || dest === "empty";
}

/** The Set-Cookie value a page visit should send, or null when the visitor's cookie is fine or none can be issued. */
async function pageCookie(request: NextRequest): Promise<string | null> {
  const secure = process.env.NODE_ENV === "production";
  const token = readSessionCookie(request.headers.get("cookie"));
  const renewed = refreshSession(token);
  if (renewed) return sessionCookie(renewed.token, { secure });
  if (verifySession(token)) return null;
  // Without a secret nothing can be signed; the page still loads and the API refuses.
  if (!sessionSecret() || !(await allowNewSession(clientIp(request)))) return null;
  return sessionCookie(createSession().token, { secure });
}

/** An API request, however its path is written: the router reads `/%61pi/suggest` as `/api/suggest`. A path that can't be decoded is treated as one. */
function isApi(request: NextRequest): boolean {
  const path = decodedPath(request.nextUrl.pathname);
  return path === null || path === "/api" || path.startsWith("/api/");
}

/** The other person's page in the partner view (/p/<room code>). It is public and needs no OnBeat session: the room's key is its only credential. */
function isPartnerPage(request: NextRequest): boolean {
  const path = decodedPath(request.nextUrl.pathname);
  return path !== null && /^\/p\/[A-Za-z0-9]{6}$/.test(path);
}

/**
 * Runs in front of every page and API request. Pages hand out the session cookie; API requests
 * must carry one and stay within their quota (see `guard`). This is the ONLY place the session,
 * the kill switches and the daily caps are enforced: no route calls `guard()`, and the routes' own
 * `isSameOrigin` lets a request with no Origin through and counts per address. So every route
 * must be matched here and known to quota.ts; route-coverage.test.ts fails when one is not, and
 * the guard refuses an /api path no quota knows.
 */
export async function proxy(request: NextRequest): Promise<Response> {
  if (isApi(request)) {
    const result = await guard(request);
    if (!result.ok) return result.response;
    const response = NextResponse.next();
    if (result.setCookie) response.headers.append("set-cookie", result.setCookie);
    return response;
  }

  const response = NextResponse.next();
  if (isPageNavigation(request) && !isPartnerPage(request)) {
    const cookie = await pageCookie(request);
    if (cookie) response.headers.append("set-cookie", cookie);
  }
  return response;
}

export const config = {
  // Everything except the build's static files, the favicon, the worker and the audio worklet.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sw.js|hearing/).*)"],
};

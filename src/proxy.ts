import { NextResponse, type NextRequest } from "next/server";
import { clientIp, guard } from "@/lib/server/guard";
import { createIssueLimiter, createSession, readSessionCookie, refreshSession, sessionCookie, sessionSecret, verifySession } from "@/lib/server/session";

// New sessions are counted per address in this process only.
const issueLimiter = createIssueLimiter();

/** A browser asking for a page (not a script, an image or a background fetch). */
function isPageNavigation(request: NextRequest): boolean {
  if (request.method !== "GET") return false;
  const mode = request.headers.get("sec-fetch-mode");
  // Browsers without Sec-Fetch headers are told apart by the HTML they ask for.
  if (!mode) return request.headers.get("accept")?.includes("text/html") ?? false;
  const dest = request.headers.get("sec-fetch-dest");
  return mode === "navigate" && (!dest || dest === "document");
}

/** The Set-Cookie value a page visit should send, or null when the visitor's cookie is fine or none can be issued. */
function pageCookie(request: NextRequest): string | null {
  const secure = process.env.NODE_ENV === "production";
  const token = readSessionCookie(request.headers.get("cookie"));
  const renewed = refreshSession(token);
  if (renewed) return sessionCookie(renewed.token, { secure });
  if (verifySession(token)) return null;
  // Without a secret nothing can be signed; the page still loads and the API refuses.
  if (!sessionSecret() || !issueLimiter.check(clientIp(request))) return null;
  return sessionCookie(createSession().token, { secure });
}

/**
 * Runs in front of every page and API request. Pages hand out the session cookie; API requests
 * must carry one and stay within their quota (see `guard`). Next.js documents proxy.ts as an
 * optimistic gate, so the routes still do their own origin, size and rate checks.
 */
export async function proxy(request: NextRequest): Promise<Response> {
  if (request.nextUrl.pathname.startsWith("/api/")) {
    const result = await guard(request);
    if (!result.ok) return result.response;
    const response = NextResponse.next();
    if (result.setCookie) response.headers.append("set-cookie", result.setCookie);
    return response;
  }

  const response = NextResponse.next();
  if (isPageNavigation(request)) {
    const cookie = pageCookie(request);
    if (cookie) response.headers.append("set-cookie", cookie);
  }
  return response;
}

export const config = {
  // Everything except the build's static files, the favicon, the worker and the audio worklet.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sw.js|hearing/).*)"],
};

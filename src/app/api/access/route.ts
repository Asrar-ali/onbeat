import { z } from "zod";
import { clientIp, isSameOrigin, json } from "@/lib/server/guard";
import {
  accessGateOn,
  allowAccessAttempt,
  createSession,
  gateCookie,
  matchAccessCode,
  readSessionCookie,
  sessionCookie,
  sessionSecret,
  verifySession,
} from "@/lib/server/session";

const BODY_MAX = 1_000;
const Body = z.strictObject({ code: z.string() });

/**
 * Entering the pilot's access code (only when ACCESS_CODE or ACCESS_CODES is set; otherwise this route does not exist).
 * The right code gets the signed session cookie with the flag that it was entered, bound to an HMAC of
 * the code, so changing a code ends the sessions made with it, and only those: a personal code's label rides in the cookie. At most 10 tries per address in 10 minutes,
 * counted whether right or wrong; the compare takes the same time wherever it differs. The code is never
 * logged, stored or echoed. The proxy has already checked that the request comes from this site.
 */
export async function POST(request: Request): Promise<Response> {
  if (!accessGateOn()) return json({ error: "not_found" }, 404);
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  if (!sessionSecret()) return json({ error: "paused" }, 503);
  if (!(await allowAccessAttempt(clientIp(request)))) return json({ error: "rate_limited" }, 429);
  if (Number(request.headers.get("content-length")) > BODY_MAX) return json({ error: "too_large" }, 413);

  const raw = await request.text();
  if (raw.length > BODY_MAX) return json({ error: "too_large" }, 413);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return json({ error: "invalid_request" }, 400);
  }
  const parsed = Body.safeParse(data);
  if (!parsed.success) return json({ error: "invalid_request" }, 400);
  const entry = matchAccessCode(parsed.data.code);
  if (!entry) return json({ error: "wrong_code" }, 401);

  const secure = process.env.NODE_ENV === "production";
  const existing = verifySession(readSessionCookie(request.headers.get("cookie")));
  const { token } = createSession(undefined, existing?.id, entry.norm, entry.personal ? entry.label : undefined);
  const res = json({ ok: true }, 200);
  res.headers.append("set-cookie", sessionCookie(token, { secure }));
  res.headers.append("set-cookie", gateCookie(false, { secure }));
  return res;
}

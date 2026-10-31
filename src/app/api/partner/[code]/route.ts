import { readBounded, resumeFrom, sameSecret } from "@/harness/partner/auth";
import { cleanText, CODE_PATTERN, PARTNER_KEY_HEADER, TYPED_TEXT_MAX } from "@/harness/partner/protocol";
import { isEnded, roomStore } from "@/harness/partner/room";
import { PartnerBody } from "@/harness/partner/schemas";
import { eventStream, SSE_HEADERS } from "@/harness/partner/stream";
import { isSameOrigin, json } from "@/lib/server/guard";
import { checkQuota } from "@/lib/server/quota";

const BODY_MAX = 8_000;

type Context = { params: Promise<{ code: string }> };

/**
 * The other person's phone. It has no OnBeat session: the proxy lets this path through without
 * the session cookie (from this site only, and counted for the caller's address), and what proves
 * the caller is the room's key, sent in the x-partner-key header (the link holds it in its
 * fragment, which no server ever sees). A room that does not exist and a wrong key are both 404,
 * so a guess learns nothing. Only a request with the right key spends the room's 60 a minute.
 */
async function openRoom(request: Request, params: Promise<{ code: string }>) {
  const { code } = await params;
  if (!CODE_PATTERN.test(code)) return { error: json({ error: "not_found" }, 404) };
  const store = roomStore();
  const room = await store.get(code);
  if (!room || !sameSecret(request.headers.get(PARTNER_KEY_HEADER), room.partnerKey)) return { error: json({ error: "not_found" }, 404) };
  if ((await checkQuota("partner-room", code)) !== "ok") return { error: json({ error: "rate_limited" }, 429) };
  return { store, room };
}

/** Captions, the person's spoken lines, the typing signal and the paused signal, as server-sent events. */
export async function GET(request: Request, { params }: Context): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  try {
    const opened = await openRoom(request, params);
    if (opened.error) return opened.error;
    return new Response(eventStream(opened.store, opened.room.code, { side: "partner", after: resumeFrom(request), signal: request.signal }), { headers: SSE_HEADERS });
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}

/** "Type it to me": a line from the other person for the person's thread. The text is untrusted data. */
export async function POST(request: Request, { params }: Context): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  try {
    const opened = await openRoom(request, params);
    if (opened.error) return opened.error;
    const raw = await readBounded(request, BODY_MAX);
    if (raw === null) return json({ error: "too_large" }, 413);
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      return json({ error: "invalid_request" }, 400);
    }
    const parsed = PartnerBody.safeParse(data);
    const text = parsed.success ? cleanText(parsed.data.text, TYPED_TEXT_MAX) : null;
    if (!text) return json({ error: "invalid_request" }, 400);
    if (isEnded(opened.room, opened.store.now())) return json({ error: "ended" }, 410);
    // Off the record: nothing reaches the person, and the other person is told so.
    if (opened.room.paused) return json({ error: "paused" }, 409);
    if (!(await opened.store.append(opened.room.code, { t: "from_partner", text }))) return json({ error: "ended" }, 410);
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}

import { resumeFrom, sameSecret } from "@/harness/partner/auth";
import { cleanText, CODE_PATTERN, TYPED_TEXT_MAX } from "@/harness/partner/protocol";
import { isEnded, roomStore } from "@/harness/partner/room";
import { PartnerBody } from "@/harness/partner/schemas";
import { eventStream, SSE_HEADERS } from "@/harness/partner/stream";
import { isSameOrigin, json } from "@/lib/server/guard";

const BODY_MAX = 8_000;

type Context = { params: Promise<{ code: string }> };

/**
 * The other person's phone. It has no OnBeat session: the proxy lets this path through without
 * the session cookie (from this site only, at 60 requests a minute for each room) and what proves
 * the caller is the room's key, `?k=`, from the link in the QR code. Wrong key: 403.
 */
async function openRoom(request: Request, params: Promise<{ code: string }>) {
  const { code } = await params;
  if (!CODE_PATTERN.test(code)) return { error: json({ error: "not_found" }, 404) };
  const store = roomStore();
  const room = await store.get(code);
  if (!room) return { error: json({ error: "not_found" }, 404) };
  if (!sameSecret(new URL(request.url).searchParams.get("k"), room.partnerKey)) return { error: json({ error: "forbidden" }, 403) };
  return { store, room };
}

/** Captions, the person's spoken lines and the typing signal, as server-sent events. */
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
  if (Number(request.headers.get("content-length")) > BODY_MAX) return json({ error: "too_large" }, 413);
  try {
    const opened = await openRoom(request, params);
    if (opened.error) return opened.error;
    const raw = await request.text();
    if (raw.length > BODY_MAX) return json({ error: "too_large" }, 413);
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
    if (!(await opened.store.append(opened.room.code, { t: "from_partner", text }))) return json({ error: "ended" }, 410);
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}

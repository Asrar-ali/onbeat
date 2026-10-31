import { createHash } from "node:crypto";
import { readBounded, resumeFrom, sameSecret } from "@/harness/partner/auth";
import { cleanText, CODE_PATTERN, HOST_TOKEN_HEADER, PUBLISH_TEXT_MAX, type CreatedRoom } from "@/harness/partner/protocol";
import { isEnded, roomStore, ROOM_TTL_MS } from "@/harness/partner/room";
import { HostBody } from "@/harness/partner/schemas";
import { eventStream, SSE_HEADERS } from "@/harness/partner/stream";
import { isSameOrigin, json } from "@/lib/server/guard";
import { readSessionCookie, verifySession } from "@/lib/server/session";

/** A publish batch is at most 10 short events; anything bigger than this is not one. */
const BODY_MAX = 32_000;

/** Who made a room, as a hash of the session: kept to limit one visitor to three rooms, never the session itself. */
function ownerOf(request: Request): string | undefined {
  const session = verifySession(readSessionCookie(request.headers.get("cookie")));
  return session ? createHash("sha256").update(session.id).digest("base64url").slice(0, 16) : undefined;
}

/**
 * The person's side of the partner view. It runs behind the session cookie like every route:
 * POST makes a room, publishes to it and ends it, GET streams back what the other person typed.
 * The room's host token proves the caller is the one who made it (in the body of a POST, in the
 * x-host-token header of the GET). What is said is kept in the room until it ends or two hours
 * pass, then deleted, and is never logged.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  const raw = await readBounded(request, BODY_MAX);
  if (raw === null) return json({ error: "too_large" }, 413);
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return json({ error: "invalid_request" }, 400);
  }
  const parsed = HostBody.safeParse(data);
  if (!parsed.success) return json({ error: "invalid_request" }, 400);
  const body = parsed.data;
  const store = roomStore();

  try {
    if (body.op === "create") {
      const room = await store.create(ownerOf(request));
      if (!room) return json({ error: "busy" }, 503);
      const created: CreatedRoom = {
        code: room.code,
        hostToken: room.hostToken,
        partnerKey: room.partnerKey,
        createdAt: room.createdAt,
        expiresAt: room.createdAt + ROOM_TTL_MS,
      };
      return json(created, 200);
    }

    const room = await store.get(body.code);
    if (!room) return json({ error: "not_found" }, 404);
    if (!sameSecret(body.hostToken, room.hostToken)) return json({ error: "forbidden" }, 403);

    if (body.op === "end") {
      await store.end(room.code);
      return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
    }

    if (isEnded(room, store.now())) return json({ error: "ended" }, 410);
    for (const event of body.events) {
      // A typing signal carries no words, and a paused signal only on or off. An empty caption is kept: it clears the partner's captions. An empty line is dropped.
      const text = event.t === "typing" ? undefined : event.t === "paused" ? event.text : cleanText(event.text, PUBLISH_TEXT_MAX);
      if (event.t === "spoken" && text === null) continue;
      if (!(await store.append(room.code, { t: event.t, ...(text ? { text } : {}) }))) return json({ error: "ended" }, 410);
    }
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}

/** `?code=…` with the host token in the x-host-token header: what the other person types to the person, as a stream of events. */
export async function GET(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  const code = new URL(request.url).searchParams.get("code") ?? "";
  if (!CODE_PATTERN.test(code)) return json({ error: "invalid_request" }, 400);
  const store = roomStore();
  try {
    const room = await store.get(code);
    if (!room) return json({ error: "not_found" }, 404);
    if (!sameSecret(request.headers.get(HOST_TOKEN_HEADER), room.hostToken)) return json({ error: "forbidden" }, 403);
    return new Response(eventStream(store, code, { side: "host", after: resumeFrom(request), signal: request.signal }), { headers: SSE_HEADERS });
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}

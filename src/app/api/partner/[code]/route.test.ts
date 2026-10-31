// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { roomStore, type Room } from "@/harness/partner/room";

let GET: (r: Request, c: { params: Promise<{ code: string }> }) => Promise<Response>;
let POST: (r: Request, c: { params: Promise<{ code: string }> }) => Promise<Response>;
let room: Room;

const ctx = (code: string) => ({ params: Promise.resolve({ code }) });
const get = (code: string, key: string | null, headers: Record<string, string> = {}) =>
  new Request(`http://localhost/api/partner/${code}`, { headers: { host: "localhost", "sec-fetch-site": "same-origin", ...(key === null ? {} : { "x-partner-key": key }), ...headers } });
const post = (code: string, key: string | null, body: unknown, origin = "http://localhost") =>
  new Request(`http://localhost/api/partner/${code}`, {
    method: "POST",
    headers: { host: "localhost", origin, "content-type": "application/json", ...(key === null ? {} : { "x-partner-key": key }) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

async function dataLines(res: Response, count: number): Promise<{ t: string; text?: string }[]> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while ((text.match(/^data: /gm) ?? []).length < count) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  return text.split("\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)));
}

beforeEach(async () => {
  vi.resetModules();
  ({ GET, POST } = await import("./route"));
  room = (await roomStore().create())!;
});

describe("GET /api/partner/[code] (the other person's phone)", () => {
  it("streams captions and spoken lines in order, to a phone that has only the key", async () => {
    const store = roomStore();
    await store.append(room.code, { t: "caption", text: "Does it hurt here?" });
    await store.append(room.code, { t: "spoken", text: "A little." });
    const res = await GET(get(room.code, room.partnerKey), ctx(room.code));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect((await dataLines(res, 2)).map((e) => `${e.t}:${e.text}`)).toEqual(["caption:Does it hurt here?", "spoken:A little."]);
  });

  it("a wrong key, no key, the host token, and a room that does not exist all get the same 404", async () => {
    const answers = [
      await GET(get(room.code, "wrong-key-wrong-key-wrong"), ctx(room.code)),
      await GET(get(room.code, null), ctx(room.code)),
      await GET(get(room.code, room.hostToken), ctx(room.code)),
      await GET(get("ZZZZZZ", room.partnerKey), ctx("ZZZZZZ")),
      await GET(get("abc", room.partnerKey), ctx("abc")),
    ];
    expect(answers.map((r) => r.status)).toEqual([404, 404, 404, 404, 404]);
    expect(await Promise.all(answers.map((r) => r.text()))).toEqual(Array(5).fill('{"error":"not_found"}'));
  });

  it("does not take the key in the address", async () => {
    const res = await GET(new Request(`http://localhost/api/partner/${room.code}?k=${room.partnerKey}`, { headers: { host: "localhost" } }), ctx(room.code));
    expect(res.status).toBe(404);
  });

  it("an ended room, asked with the right key, says ended and nothing of what was said in it", async () => {
    await roomStore().append(room.code, { t: "spoken", text: "Private" });
    await roomStore().end(room.code);
    const res = await GET(get(room.code, room.partnerKey), ctx(room.code));
    const events = await dataLines(res, 1);
    expect(events).toEqual([expect.objectContaining({ t: "ended" })]);
    expect(JSON.stringify(events)).not.toContain("Private");
  });

  it("carries on after Last-Event-ID", async () => {
    const store = roomStore();
    const a = (await store.append(room.code, { t: "spoken", text: "one" }))!;
    await store.append(room.code, { t: "spoken", text: "two" });
    const res = await GET(get(room.code, room.partnerKey, { "last-event-id": String(a.seq) }), ctx(room.code));
    expect((await dataLines(res, 1))[0].text).toBe("two");
  });

  it("tells the phone when sharing is paused", async () => {
    await roomStore().append(room.code, { t: "paused", text: "on" });
    const res = await GET(get(room.code, room.partnerKey), ctx(room.code));
    expect((await dataLines(res, 1))[0]).toMatchObject({ t: "paused", text: "on" });
  });
});

describe("POST /api/partner/[code] (type it to me)", () => {
  it("adds what the partner typed, for the person's device", async () => {
    const res = await POST(post(room.code, room.partnerKey, { text: "  Please\nbreathe in. " }), ctx(room.code));
    expect(res.status).toBe(204);
    const events = await roomStore().read(room.code, 0);
    expect(events.map((e) => [e.t, e.text])).toEqual([["from_partner", "Please breathe in."]]);
  });

  it("404 for a wrong key or no room; 400 for empty or bad text; long text is cut to 280", async () => {
    expect((await POST(post(room.code, "x".repeat(24), { text: "hi" }), ctx(room.code))).status).toBe(404);
    expect((await POST(post(room.code, null, { text: "hi" }), ctx(room.code))).status).toBe(404);
    expect((await POST(post("ZZZZZZ", room.partnerKey, { text: "hi" }), ctx("ZZZZZZ"))).status).toBe(404);
    expect((await POST(post(room.code, room.partnerKey, { text: "   " }), ctx(room.code))).status).toBe(400);
    expect((await POST(post(room.code, room.partnerKey, { nope: 1 }), ctx(room.code))).status).toBe(400);
    expect((await POST(post(room.code, room.partnerKey, "{bad"), ctx(room.code))).status).toBe(400);
    expect(await roomStore().read(room.code, 0)).toEqual([]);
    await POST(post(room.code, room.partnerKey, { text: "a".repeat(900) }), ctx(room.code));
    expect((await roomStore().read(room.code, 0))[0].text).toHaveLength(280);
  });

  it("403 from another site", async () => {
    expect((await POST(post(room.code, room.partnerKey, { text: "hi" }, "https://evil.example"), ctx(room.code))).status).toBe(403);
  });

  it("410 once the room has ended", async () => {
    await roomStore().end(room.code);
    const res = await POST(post(room.code, room.partnerKey, { text: "hi" }), ctx(room.code));
    expect(res.status).toBe(410);
    expect(await res.json()).toEqual({ error: "ended" });
  });

  it("409 while off the record: nothing reaches the person, and the phone is told", async () => {
    await roomStore().append(room.code, { t: "paused", text: "on" });
    const res = await POST(post(room.code, room.partnerKey, { text: "hi" }), ctx(room.code));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "paused" });
    expect(await roomStore().read(room.code, 0).then((es) => es.filter((e) => e.t === "from_partner"))).toEqual([]);
    await roomStore().append(room.code, { t: "paused", text: "off" });
    expect((await POST(post(room.code, room.partnerKey, { text: "hi" }), ctx(room.code))).status).toBe(204);
  });

  it("reads a body with no Content-Length only up to the limit", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"text":"' + "x".repeat(20_000) + '"}'));
        controller.close();
      },
    });
    const req = new Request(`http://localhost/api/partner/${room.code}`, { method: "POST", headers: { host: "localhost", origin: "http://localhost", "x-partner-key": room.partnerKey }, body: stream, duplex: "half" } as RequestInit);
    expect((await POST(req, ctx(room.code))).status).toBe(413);
  });
});

describe("the room's 60 a minute", () => {
  it("is spent only by requests with the right key: 61 wrong guesses leave the real partner their 60", async () => {
    for (let i = 0; i < 61; i++) expect((await GET(get(room.code, `wrong-key-${i}-wrong-key-wrong`), ctx(room.code))).status).toBe(404);
    for (let i = 0; i < 60; i++) {
      const res = await POST(post(room.code, room.partnerKey, { text: `message ${i}` }), ctx(room.code));
      expect(res.status, `message ${i + 1}`).toBe(204);
    }
    const over = await POST(post(room.code, room.partnerKey, { text: "one too many" }), ctx(room.code));
    expect(over.status).toBe(429);
    expect(await over.json()).toEqual({ error: "rate_limited" });
    // Another room has its own.
    const other = (await roomStore().create())!;
    expect((await POST(post(other.code, other.partnerKey, { text: "hi" }), ctx(other.code))).status).toBe(204);
  });
});

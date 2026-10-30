// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { roomStore, type Room } from "@/harness/partner/room";

let GET: (r: Request, c: { params: Promise<{ code: string }> }) => Promise<Response>;
let POST: (r: Request, c: { params: Promise<{ code: string }> }) => Promise<Response>;
let room: Room;

const ctx = (code: string) => ({ params: Promise.resolve({ code }) });
const get = (code: string, key: string | null, headers: Record<string, string> = {}) =>
  new Request(`http://localhost/api/partner/${code}${key === null ? "" : `?k=${key}`}`, { headers: { host: "localhost", "sec-fetch-site": "same-origin", ...headers } });
const post = (code: string, key: string | null, body: unknown, origin = "http://localhost") =>
  new Request(`http://localhost/api/partner/${code}${key === null ? "" : `?k=${key}`}`, {
    method: "POST",
    headers: { host: "localhost", origin, "content-type": "application/json" },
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

  it("403 with a wrong key or none, and the host token does not open it; 404 for no such room", async () => {
    expect((await GET(get(room.code, "wrong-key-wrong-key-wrong"), ctx(room.code))).status).toBe(403);
    expect((await GET(get(room.code, null), ctx(room.code))).status).toBe(403);
    expect((await GET(get(room.code, room.hostToken), ctx(room.code))).status).toBe(403);
    expect((await GET(get("ZZZZZZ", room.partnerKey), ctx("ZZZZZZ"))).status).toBe(404);
    expect((await GET(get("abc", room.partnerKey), ctx("abc"))).status).toBe(404);
  });

  it("an ended room sends ended", async () => {
    await roomStore().end(room.code);
    const res = await GET(get(room.code, room.partnerKey), ctx(room.code));
    expect((await dataLines(res, 1))[0].t).toBe("ended");
  });

  it("carries on after Last-Event-ID", async () => {
    const store = roomStore();
    const a = (await store.append(room.code, { t: "spoken", text: "one" }))!;
    await store.append(room.code, { t: "spoken", text: "two" });
    const res = await GET(get(room.code, room.partnerKey, { "last-event-id": String(a.seq) }), ctx(room.code));
    expect((await dataLines(res, 1))[0].text).toBe("two");
  });
});

describe("POST /api/partner/[code] (type it to me)", () => {
  it("adds what the partner typed, for the person's device", async () => {
    const res = await POST(post(room.code, room.partnerKey, { text: "  Please\nbreathe in. " }), ctx(room.code));
    expect(res.status).toBe(204);
    const events = await roomStore().read(room.code, 0);
    expect(events.map((e) => [e.t, e.text])).toEqual([["from_partner", "Please breathe in."]]);
  });

  it("403 with a wrong key; 404 for no room; 400 for empty or bad text; long text is cut to 280", async () => {
    expect((await POST(post(room.code, "x".repeat(24), { text: "hi" }), ctx(room.code))).status).toBe(403);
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
});

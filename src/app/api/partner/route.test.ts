// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isEnded, roomStore } from "@/harness/partner/room";
import { createSession, SESSION_COOKIE } from "@/lib/server/session";

let POST: (r: Request) => Promise<Response>;
let GET: (r: Request) => Promise<Response>;

const post = (body: unknown, origin = "http://localhost") =>
  new Request("http://localhost/api/partner", { method: "POST", headers: { host: "localhost", origin, "content-type": "application/json" }, body: JSON.stringify(body) });
const get = (query: string, token?: string) =>
  new Request(`http://localhost/api/partner?${query}`, { headers: { host: "localhost", "sec-fetch-site": "same-origin", ...(token ? { "x-host-token": token } : {}) } });

async function create() {
  const res = await POST(post({ op: "create" }));
  expect(res.status).toBe(200);
  return (await res.json()) as { code: string; hostToken: string; partnerKey: string; createdAt: number; expiresAt: number };
}

async function lines(res: Response, count: number): Promise<string[]> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while ((text.match(/^data: /gm) ?? []).length < count) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  return text.split("\n").filter((l) => l.startsWith("data: ")).map((l) => l.slice(6));
}

beforeEach(async () => {
  vi.stubEnv("SESSION_SECRET", "test-secret-of-at-least-thirty-two-characters");
  vi.resetModules();
  ({ POST, GET } = await import("./route"));
});
afterEach(() => vi.unstubAllEnvs());

describe("POST /api/partner (the person's device)", () => {
  it("creates a room: a 6 character code, the host token, and the partner's key", async () => {
    const room = await create();
    expect(room.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(room.hostToken).toBeTruthy();
    expect(room.partnerKey).toBeTruthy();
    expect(room.expiresAt - room.createdAt).toBe(2 * 60 * 60 * 1000);
    expect((await roomStore().get(room.code))?.hostToken).toBe(room.hostToken);
  });

  it("publishes events in order, stamped by the server", async () => {
    const room = await create();
    const res = await POST(post({ op: "publish", code: room.code, hostToken: room.hostToken, events: [{ t: "caption", text: "Hello" }, { t: "spoken", text: "Hi, I am here." }] }));
    expect(res.status).toBe(204);
    const events = await roomStore().read(room.code, 0);
    expect(events.map((e) => [e.t, e.text])).toEqual([["caption", "Hello"], ["spoken", "Hi, I am here."]]);
    expect(events[0].at).toBeGreaterThan(0);
  });

  it("403 on a wrong host token, and nothing is published", async () => {
    const room = await create();
    const res = await POST(post({ op: "publish", code: room.code, hostToken: "x".repeat(24), events: [{ t: "spoken", text: "nope" }] }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden" });
    // The partner's key is not the host token.
    expect((await POST(post({ op: "publish", code: room.code, hostToken: room.partnerKey, events: [{ t: "spoken", text: "nope" }] }))).status).toBe(403);
    expect((await POST(post({ op: "end", code: room.code, hostToken: "y".repeat(24) }))).status).toBe(403);
    expect(await roomStore().read(room.code, 0)).toEqual([]);
  });

  it("404 for a room that does not exist; 400 for a body that is not one of the three; 403 for another site", async () => {
    expect((await POST(post({ op: "publish", code: "ABCDEF", hostToken: "x".repeat(24), events: [{ t: "spoken", text: "a" }] }))).status).toBe(404);
    expect((await POST(post({ op: "nope" }))).status).toBe(400);
    expect((await POST(post({ op: "publish", code: "abc", hostToken: "x".repeat(24), events: [] }))).status).toBe(400);
    expect((await POST(post({ op: "publish", code: "ABCDEF", hostToken: "x".repeat(24), events: [{ t: "from_partner", text: "x" }] }))).status).toBe(400);
    expect((await POST(post({ op: "create" }, "https://evil.example"))).status).toBe(403);
    expect((await POST(new Request("http://localhost/api/partner", { method: "POST", body: "{not json" }))).status).toBe(400);
  });

  it("cleans the text it keeps: one line, no control characters, cut to 1000", async () => {
    const room = await create();
    await POST(post({ op: "publish", code: room.code, hostToken: room.hostToken, events: [{ t: "spoken", text: `  two\nlines\u0007 ${"x".repeat(1200)}` }, { t: "spoken", text: "   " }, { t: "typing", text: "ignored" }, { t: "caption", text: "  " }] }));
    const events = await roomStore().read(room.code, 0);
    // An empty line is dropped; an empty caption stays, and clears the partner's captions.
    expect(events.map((e) => e.t)).toEqual(["spoken", "typing", "caption"]);
    expect(events[2].text).toBeUndefined();
    expect(events[0].text?.startsWith("two lines ")).toBe(true);
    expect(events[0].text).toHaveLength(1000);
    // A typing signal carries no words.
    expect(events[1].text).toBeUndefined();
  });

  it("ending a room sends ended, and publishing after that is 410", async () => {
    const room = await create();
    expect((await POST(post({ op: "end", code: room.code, hostToken: room.hostToken }))).status).toBe(204);
    expect(isEnded((await roomStore().get(room.code))!, roomStore().now())).toBe(true);
    const late = await POST(post({ op: "publish", code: room.code, hostToken: room.hostToken, events: [{ t: "spoken", text: "late" }] }));
    expect(late.status).toBe(410);
    // Ending twice is fine.
    expect((await POST(post({ op: "end", code: room.code, hostToken: room.hostToken }))).status).toBe(204);
  });

  it("is not cached", async () => {
    expect((await POST(post({ op: "create" }))).headers.get("cache-control")).toBe("no-store");
  });
});

describe("POST /api/partner: limits", () => {
  it("one session can have three rooms: a fourth ends its oldest and leaves other sessions' rooms alone", async () => {
    const token = createSession().token;
    const make = async (cookie: string) => {
      const res = await POST(new Request("http://localhost/api/partner", { method: "POST", headers: { host: "localhost", origin: "http://localhost", cookie: `${SESSION_COOKIE}=${cookie}` }, body: JSON.stringify({ op: "create" }) }));
      return (await res.json()) as { code: string };
    };
    const rooms = [await make(token), await make(token), await make(token)];
    const other = await make(createSession().token);
    await roomStore().append(rooms[0].code, { t: "spoken", text: "oldest room's words" });
    const fourth = await make(token);
    const store = roomStore();
    expect(isEnded((await store.get(rooms[0].code))!, store.now())).toBe(true);
    expect(await store.read(rooms[0].code, 0)).toEqual([]);
    for (const { code } of [rooms[1], rooms[2], fourth, other]) expect(isEnded((await store.get(code))!, store.now())).toBe(false);
  });

  it("reads a body with no Content-Length only up to the limit", async () => {
    const stream = (size: number) =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"op":"create","pad":"' + "x".repeat(size) + '"}'));
          controller.close();
        },
      });
    const post = (size: number) => POST(new Request("http://localhost/api/partner", { method: "POST", headers: { host: "localhost", origin: "http://localhost" }, body: stream(size), duplex: "half" } as RequestInit));
    expect((await post(100)).status).toBe(200);
    expect((await post(40_000)).status).toBe(413);
  });

  it("takes the paused signal, on or off, and nothing else", async () => {
    const room = await create();
    const publish = (events: unknown[]) => POST(post({ op: "publish", code: room.code, hostToken: room.hostToken, events }));
    expect((await publish([{ t: "paused", text: "on" }])).status).toBe(204);
    expect((await roomStore().get(room.code))?.paused).toBe(true);
    expect((await publish([{ t: "paused", text: "off" }])).status).toBe(204);
    expect((await roomStore().get(room.code))?.paused).toBeUndefined();
    expect((await publish([{ t: "paused", text: "maybe" }])).status).toBe(400);
    expect((await publish([{ t: "paused" }])).status).toBe(400);
  });

  it("ending a room deletes what was said in it", async () => {
    const room = await create();
    await POST(post({ op: "publish", code: room.code, hostToken: room.hostToken, events: [{ t: "spoken", text: "Private" }, { t: "caption", text: "Private too" }] }));
    await POST(post({ op: "end", code: room.code, hostToken: room.hostToken }));
    expect(await roomStore().read(room.code, 0)).toEqual([]);
  });
});

describe("GET /api/partner (what the other person typed, for the person's device)", () => {
  it("streams only what the partner typed, with the host token", async () => {
    const room = await create();
    const store = roomStore();
    await store.append(room.code, { t: "spoken", text: "mine" });
    await store.append(room.code, { t: "from_partner", text: "Take a breath" });
    const res = await GET(get(`code=${room.code}`, room.hostToken));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(res.headers.get("cache-control")).toContain("no-store");
    const got = await lines(res, 1);
    expect(JSON.parse(got[0])).toMatchObject({ t: "from_partner", text: "Take a breath" });
  });

  it("403 with a wrong token, 404 for no room, 400 without a code", async () => {
    const room = await create();
    expect((await GET(get(`code=${room.code}`, room.partnerKey))).status).toBe(403);
    expect((await GET(get(`code=${room.code}`))).status).toBe(403);
    // The token is not accepted in the address, where it would reach server logs.
    expect((await GET(get(`code=${room.code}&token=${room.hostToken}`))).status).toBe(403);
    expect((await GET(get(`code=ABCDEF`, "x".repeat(24)))).status).toBe(404);
    expect((await GET(get(""))).status).toBe(400);
  });

  it("carries on after Last-Event-ID", async () => {
    const room = await create();
    const store = roomStore();
    const first = (await store.append(room.code, { t: "from_partner", text: "one" }))!;
    await store.append(room.code, { t: "from_partner", text: "two" });
    const req = new Request(`http://localhost/api/partner?code=${room.code}`, { headers: { host: "localhost", "x-host-token": room.hostToken, "last-event-id": String(first.seq) } });
    const got = await lines(await GET(req), 1);
    expect(JSON.parse(got[0]).text).toBe("two");
  });
});

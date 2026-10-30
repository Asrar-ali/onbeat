// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { CODE_ALPHABET, isEnded, memoryRoomStore, MAX_EVENTS, ROOM_TTL_MS, roomStore, upstashRoomStore, type RoomStore } from "./room";
import { fakeUpstash } from "./fake-upstash.test-util";

/** Both stores must behave the same: the contract is run against each. */
const stores: [string, (now: () => number) => RoomStore][] = [
  ["memory", (now) => memoryRoomStore({ now })],
  ["upstash", (now) => upstashRoomStore("https://upstash.test", "token", { now, fetchImpl: fakeUpstash(now).fetch })],
];

describe.each(stores)("room store (%s)", (_name, make) => {
  const clock = () => {
    const c = { t: 1_000_000 };
    return { c, now: () => c.t };
  };

  it("creates a room with a 6 character code from the unambiguous alphabet, and two secrets", async () => {
    const { now } = clock();
    const store = make(now);
    const room = (await store.create())!;
    expect(room.code).toMatch(/^[A-Z0-9]{6}$/);
    for (const ch of room.code) expect(CODE_ALPHABET).toContain(ch);
    for (const bad of "0O1IL") expect(CODE_ALPHABET).not.toContain(bad);
    expect(room.hostToken.length).toBeGreaterThanOrEqual(20);
    expect(room.partnerKey.length).toBeGreaterThanOrEqual(20);
    expect(room.hostToken).not.toBe(room.partnerKey);
    expect(room.createdAt).toBe(1_000_000);
    expect(room.endedAt).toBeUndefined();
    expect(await store.get(room.code)).toEqual(room);
    expect(await store.get("NOSUCH")).toBeNull();
  });

  it("keeps events in order with rising numbers, and reads only what is newer", async () => {
    const { now } = clock();
    const store = make(now);
    const { code } = (await store.create())!;
    const a = (await store.append(code, { t: "caption", text: "Hello" }))!;
    const b = (await store.append(code, { t: "spoken", text: "Hi there" }))!;
    const c = (await store.append(code, { t: "typing" }))!;
    expect(b.seq).toBeGreaterThan(a.seq);
    expect(c.seq).toBeGreaterThan(b.seq);
    expect((await store.read(code, 0)).map((e) => [e.t, e.text])).toEqual([
      ["caption", "Hello"],
      ["spoken", "Hi there"],
      ["typing", undefined],
    ]);
    expect((await store.read(code, b.seq)).map((e) => e.t)).toEqual(["typing"]);
    expect(await store.read(code, c.seq)).toEqual([]);
  });

  it("keeps only the newest caption and typing signal, so they never push out the spoken lines", async () => {
    const { now } = clock();
    const store = make(now);
    const { code } = (await store.create())!;
    await store.append(code, { t: "spoken", text: "First line" });
    for (let i = 0; i < MAX_EVENTS + 50; i++) await store.append(code, { t: "caption", text: `word ${i}` });
    await store.append(code, { t: "spoken", text: "Second line" });
    const all = await store.read(code, 0);
    expect(all.filter((e) => e.t === "caption")).toHaveLength(1);
    expect(all.find((e) => e.t === "caption")?.text).toBe(`word ${MAX_EVENTS + 49}`);
    expect(all.filter((e) => e.t === "spoken").map((e) => e.text)).toEqual(["First line", "Second line"]);
  });

  it("keeps at most 200 lines", async () => {
    const { now } = clock();
    const store = make(now);
    const { code } = (await store.create())!;
    for (let i = 0; i < MAX_EVENTS + 30; i++) await store.append(code, { t: "spoken", text: `line ${i}` });
    const lines = await store.read(code, 0);
    expect(lines).toHaveLength(MAX_EVENTS);
    expect(lines[0].text).toBe("line 30");
    expect(lines.at(-1)?.text).toBe(`line ${MAX_EVENTS + 29}`);
  });

  it("stamps each event with the time it arrived", async () => {
    const { c, now } = clock();
    const store = make(now);
    const { code } = (await store.create())!;
    c.t += 5000;
    expect((await store.append(code, { t: "spoken", text: "x" }))?.at).toBe(1_005_000);
  });

  it("ending a room adds an ended event, refuses later events, and stays ended", async () => {
    const { c, now } = clock();
    const store = make(now);
    const room = (await store.create())!;
    c.t += 10;
    expect(await store.end(room.code)).toBe(true);
    expect(await store.append(room.code, { t: "spoken", text: "late" })).toBeNull();
    expect((await store.read(room.code, 0)).map((e) => e.t)).toEqual(["ended"]);
    expect((await store.get(room.code))?.endedAt).toBe(1_000_010);
    expect(await store.end(room.code)).toBe(true);
    expect((await store.read(room.code, 0)).filter((e) => e.t === "ended")).toHaveLength(1);
    expect(await store.end("NOSUCH")).toBe(false);
  });

  it("a room is over two hours after it was made", async () => {
    const { c, now } = clock();
    const store = make(now);
    const room = (await store.create())!;
    expect(isEnded(room, now())).toBe(false);
    c.t += ROOM_TTL_MS - 1;
    expect(isEnded((await store.get(room.code))!, now())).toBe(false);
    expect(await store.append(room.code, { t: "spoken", text: "still here" })).not.toBeNull();
    c.t += 1;
    const expired = (await store.get(room.code))!;
    expect(isEnded(expired, now())).toBe(true);
    expect(await store.append(room.code, { t: "spoken", text: "too late" })).toBeNull();
  });

  it("wait returns at once when something newer is already there, and wakes when an event arrives", async () => {
    const { now } = clock();
    const store = make(now);
    const { code } = (await store.create())!;
    const first = (await store.append(code, { t: "spoken", text: "a" }))!;
    const started = Date.now();
    await store.wait(code, 0, 5000);
    expect(Date.now() - started).toBeLessThan(500);
    const waiting = store.wait(code, first.seq, 5000);
    setTimeout(() => void store.append(code, { t: "spoken", text: "b" }), 20);
    await waiting;
    expect(Date.now() - started).toBeLessThan(2500);
  });

  it("wait gives up when its signal is aborted", async () => {
    const { now } = clock();
    const store = make(now);
    const { code } = (await store.create())!;
    const ac = new AbortController();
    const waiting = store.wait(code, 99, 60_000, ac.signal);
    ac.abort();
    await waiting;
  });
});

describe("memory room store limits", () => {
  it("refuses new rooms when full, and makes room by dropping rooms long over", async () => {
    let t = 0;
    const store = memoryRoomStore({ now: () => t, maxRooms: 3 });
    const rooms = [await store.create(), await store.create(), await store.create()];
    expect(rooms.every(Boolean)).toBe(true);
    expect(await store.create()).toBeNull();
    t += ROOM_TTL_MS + 60 * 60 * 1000 + 1;
    expect(await store.create()).not.toBeNull();
    expect(await store.get(rooms[0]!.code)).toBeNull();
  });
});

describe("roomStore: which relay is used", () => {
  it("is memory without Upstash settings, and for PARTNER_RELAY=memory even with them", () => {
    expect(roomStore({}).kind).toBe("memory");
    expect(roomStore({ UPSTASH_REDIS_REST_URL: "https://u.test", UPSTASH_REDIS_REST_TOKEN: "t", PARTNER_RELAY: "memory" }).kind).toBe("memory");
  });

  it("is Upstash when both settings are there, or when PARTNER_RELAY=upstash asks for it", () => {
    expect(roomStore({ UPSTASH_REDIS_REST_URL: "https://u.test", UPSTASH_REDIS_REST_TOKEN: "t" }).kind).toBe("upstash");
    expect(roomStore({ UPSTASH_REDIS_REST_URL: "https://u.test", UPSTASH_REDIS_REST_TOKEN: "t", PARTNER_RELAY: "upstash" }).kind).toBe("upstash");
  });

  it("falls back to memory, with one plain warning, when upstash is asked for without settings", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(roomStore({ PARTNER_RELAY: "upstash" }).kind).toBe("memory");
    expect(roomStore({ PARTNER_RELAY: "upstash" }).kind).toBe("memory");
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it("is one store per process for the same settings", () => {
    expect(roomStore({})).toBe(roomStore({}));
  });
});

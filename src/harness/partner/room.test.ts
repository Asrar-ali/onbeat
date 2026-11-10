// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { fakeUpstash } from "./fake-upstash.test-util";
import { CODE_ALPHABET, isEnded, MAX_EVENTS, MAX_ROOMS_PER_OWNER, MAX_ROOMS_CREATED_PER_HOUR, memoryRoomStore, ROOM_TTL_MS, roomStore, TOMBSTONE_MS, upstashRoomStore, type RoomStore } from "./room";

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

  it("an empty caption is kept without words, which clears the partner's captions", async () => {
    const { now } = clock();
    const store = make(now);
    const { code } = (await store.create())!;
    await store.append(code, { t: "caption", text: "Hello" });
    await store.append(code, { t: "caption" });
    const [caption] = await store.read(code, 0);
    expect(caption.t).toBe("caption");
    expect(caption.text).toBeUndefined();
  });

  it("the paused signal shows on the room while it is on, and the newest one wins", async () => {
    const { now } = clock();
    const store = make(now);
    const { code } = (await store.create())!;
    expect((await store.get(code))?.paused).toBeUndefined();
    await store.append(code, { t: "paused", text: "on" });
    expect((await store.get(code))?.paused).toBe(true);
    expect((await store.read(code, 0)).map((e) => [e.t, e.text])).toEqual([["paused", "on"]]);
    await store.append(code, { t: "paused", text: "off" });
    expect((await store.get(code))?.paused).toBeUndefined();
  });

  it("ending a room deletes everything said in it, refuses later events, and stays ended", async () => {
    const { c, now } = clock();
    const store = make(now);
    const room = (await store.create())!;
    await store.append(room.code, { t: "spoken", text: "A private line" });
    await store.append(room.code, { t: "caption", text: "A private caption" });
    await store.append(room.code, { t: "from_partner", text: "A typed line" });
    c.t += 10;
    expect(await store.end(room.code)).toBe(true);
    expect(await store.read(room.code, 0)).toEqual([]);
    expect(await store.append(room.code, { t: "spoken", text: "late" })).toBeNull();
    expect(await store.read(room.code, 0)).toEqual([]);
    const ended = (await store.get(room.code))!;
    expect(ended.endedAt).toBe(1_000_010);
    expect(isEnded(ended, now())).toBe(true);
    expect(await store.end(room.code)).toBe(true);
    expect(await store.end("NOSUCH")).toBe(false);
  });

  it("an ended room is remembered for ten minutes, and then forgotten", async () => {
    const { c, now } = clock();
    const store = make(now);
    const room = (await store.create())!;
    await store.end(room.code);
    c.t += TOMBSTONE_MS - 1;
    expect(isEnded((await store.get(room.code))!, now())).toBe(true);
    c.t += 2;
    expect(await store.get(room.code)).toBeNull();
  });

  it("a room is over two hours after it was made, and what was said in it is gone the moment that is noticed", async () => {
    const { c, now } = clock();
    const store = make(now);
    const room = (await store.create())!;
    await store.append(room.code, { t: "spoken", text: "Said in the first two hours" });
    expect(isEnded(room, now())).toBe(false);
    c.t += ROOM_TTL_MS - 1;
    expect(isEnded((await store.get(room.code))!, now())).toBe(false);
    expect(await store.append(room.code, { t: "spoken", text: "still here" })).not.toBeNull();
    expect((await store.read(room.code, 0)).map((e) => e.text)).toEqual(["Said in the first two hours", "still here"]);
    c.t += 1;
    const expired = (await store.get(room.code))!;
    expect(isEnded(expired, now())).toBe(true);
    expect(await store.read(room.code, 0)).toEqual([]);
    expect(await store.append(room.code, { t: "spoken", text: "too late" })).toBeNull();
    // Its tombstone is ten minutes from the end of its life, not from when someone looked.
    c.t += TOMBSTONE_MS;
    expect(await store.get(room.code)).toBeNull();
  });

  it("opening rooms ends an owner's oldest once it has three, and leaves other owners alone", async () => {
    const { c, now } = clock();
    const store = make(now);
    const mine: string[] = [];
    for (let i = 0; i < MAX_ROOMS_PER_OWNER; i++) {
      c.t += 1000;
      mine.push((await store.create("owner-a"))!.code);
    }
    const other = (await store.create("owner-b"))!;
    await store.append(mine[0], { t: "spoken", text: "oldest room's words" });
    c.t += 1000;
    const fourth = (await store.create("owner-a"))!;
    expect(isEnded((await store.get(mine[0]))!, now())).toBe(true);
    expect(await store.read(mine[0], 0)).toEqual([]);
    for (const code of [mine[1], mine[2], fourth.code, other.code]) expect(isEnded((await store.get(code))!, now())).toBe(false);
  });
});

describe.each(stores)("room store (%s): how many rooms a session may make", (_name, make) => {
  it("lets one session make 10 rooms an hour, refuses the 11th, and starts again after the hour", async () => {
    let t = 1_000_000;
    const store = make(() => t);
    expect(MAX_ROOMS_CREATED_PER_HOUR).toBe(10);
    for (let i = 0; i < MAX_ROOMS_CREATED_PER_HOUR; i++) {
      t += 1000;
      expect(await store.create("owner-a"), String(i)).not.toBeNull();
    }
    t += 1000;
    expect(await store.create("owner-a")).toBeNull();
    // Another session is counted on its own.
    expect(await store.create("owner-b")).not.toBeNull();
    t += 60 * 60 * 1000;
    expect(await store.create("owner-a")).not.toBeNull();
  });
});

describe("memory room store limits", () => {
  it("does not count ended rooms toward the cap of 1000", async () => {
    const t = 0;
    const store = memoryRoomStore({ now: () => t, maxRooms: 3 });
    const rooms = [(await store.create())!, (await store.create())!, (await store.create())!];
    expect(await store.create()).toBeNull();
    await store.end(rooms[0].code);
    // Its tombstone is still kept for ten minutes, but it is not a room in use.
    expect(await store.create()).not.toBeNull();
  });

  it("refuses new rooms when full, and makes room by dropping rooms that are long over", async () => {
    let t = 0;
    const store = memoryRoomStore({ now: () => t, maxRooms: 3 });
    const rooms = [await store.create(), await store.create(), await store.create()];
    expect(rooms.every(Boolean)).toBe(true);
    expect(await store.create()).toBeNull();
    t += ROOM_TTL_MS + TOMBSTONE_MS;
    expect(await store.create()).not.toBeNull();
    expect(await store.get(rooms[0]!.code)).toBeNull();
  });

  it("every create sweeps: a room that expired has lost its words before anyone asks about it", async () => {
    let t = 0;
    const store = memoryRoomStore({ now: () => t });
    const room = (await store.create())!;
    await store.append(room.code, { t: "spoken", text: "Said long ago" });
    t = ROOM_TTL_MS + 1;
    await store.create();
    // Looking the room up now is not what purged it: reading it shows nothing, and so would any later look.
    expect(await store.read(room.code, 0)).toEqual([]);
  });
});

describe("upstash room store: what is kept, and for how long", () => {
  const make = () => {
    const c = { t: 1_000_000 };
    const now = () => c.t;
    const fake = fakeUpstash(now);
    return { c, now, fake, store: upstashRoomStore("https://upstash.test", "token", { now, fetchImpl: fake.fetch }) };
  };
  const endOfLife = (createdAt: number) => createdAt + ROOM_TTL_MS;

  it("no key holding words outlives the room's two hours, whatever is published", async () => {
    const { c, fake, store } = make();
    const room = (await store.create())!;
    c.t += 3_600_000;
    for (const e of [{ t: "spoken", text: "a" }, { t: "caption", text: "b" }, { t: "typing" }, { t: "paused", text: "on" }] as const) await store.append(room.code, e);
    const keys = fake.dump();
    expect(keys.length).toBeGreaterThanOrEqual(5);
    for (const { key, until } of keys) {
      if (key === `onbeat:partner:${room.code}`) expect(until).toBeLessThanOrEqual(endOfLife(room.createdAt) + TOMBSTONE_MS + 1000);
      else expect(until, key).toBeLessThanOrEqual(endOfLife(room.createdAt) + 1000);
    }
  });

  it("ending deletes every key but the tombstone, which goes within ten minutes", async () => {
    const { c, fake, store } = make();
    const room = (await store.create())!;
    for (const e of [{ t: "spoken", text: "a" }, { t: "caption", text: "b" }, { t: "typing" }, { t: "paused", text: "on" }, { t: "from_partner", text: "c" }] as const) await store.append(room.code, e);
    expect(fake.dump().length).toBeGreaterThan(2);
    c.t += 1000;
    await store.end(room.code);
    const left = fake.dump();
    expect(left.map((k) => k.key)).toEqual([`onbeat:partner:${room.code}`]);
    expect(left[0].until).toBeLessThanOrEqual(c.t + TOMBSTONE_MS + 1000);
    expect(JSON.stringify(left)).not.toContain("private");
  });

  it("a room's words are gone with its keys at the end of two hours, and its tombstone ten minutes later", async () => {
    const { c, fake, store } = make();
    const room = (await store.create())!;
    await store.append(room.code, { t: "spoken", text: "a" });
    c.t = endOfLife(room.createdAt) + 1;
    expect(fake.dump().map((k) => k.key)).toEqual([`onbeat:partner:${room.code}`]);
    expect(await store.read(room.code, 0)).toEqual([]);
    expect(isEnded((await store.get(room.code))!, c.t)).toBe(true);
    c.t = endOfLife(room.createdAt) + TOMBSTONE_MS + 1000;
    expect(await store.get(room.code)).toBeNull();
  });

  it("adds an event in one atomic step: a single EVAL, not a counter bump and then a write", async () => {
    const { fake, store } = make();
    const room = (await store.create())!;
    fake.calls.length = 0;
    await store.append(room.code, { t: "spoken", text: "hello" });
    const commands = fake.calls.flat().map((c) => c[0]);
    expect(commands.filter((c) => c === "EVAL")).toHaveLength(1);
    expect(commands).not.toContain("INCR");
    expect(commands).not.toContain("RPUSH");
  });

  it("an event for a room that ended or never was is not added", async () => {
    const { store } = make();
    expect(await store.append("NOSUCH", { t: "spoken", text: "x" })).toBeNull();
    const room = (await store.create())!;
    await store.end(room.code);
    expect(await store.append(room.code, { t: "spoken", text: "x" })).toBeNull();
  });
});

describe.each(stores)("wait (%s)", (_name, make) => {
  it("returns at once when something newer is already there, and wakes when an event arrives or the room ends", async () => {
    const store = make(() => 1_000_000);
    const { code } = (await store.create())!;
    const first = (await store.append(code, { t: "spoken", text: "a" }))!;
    const started = Date.now();
    await store.wait(code, 0, 5000);
    expect(Date.now() - started).toBeLessThan(500);
    const waiting = store.wait(code, first.seq, 5000);
    setTimeout(() => void store.append(code, { t: "spoken", text: "b" }), 20);
    await waiting;
    expect(Date.now() - started).toBeLessThan(2500);
    const next = store.wait(code, 99, 5000);
    setTimeout(() => void store.end(code), 20);
    await next;
    expect(Date.now() - started).toBeLessThan(4500);
  });

  it("gives up when its signal is aborted", async () => {
    const store = make(() => 1_000_000);
    const { code } = (await store.create())!;
    const ac = new AbortController();
    const waiting = store.wait(code, 99, 60_000, ac.signal);
    ac.abort();
    await waiting;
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

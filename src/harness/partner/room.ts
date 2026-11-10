import { randomBytes, randomInt } from "node:crypto";

/**
 * Rooms for the partner view: the person shares a QR code, the other person's phone shows live
 * captions and the person's lines, and can type a line back. A room lives in this process's memory,
 * or in Upstash Redis when its two variables are set (PARTNER_RELAY=memory|upstash picks one
 * explicitly). Rooms last two hours at most and keep at most 200 lines. When a room ends, or is
 * first seen to have expired, everything said in it is deleted at once; only a tiny tombstone
 * (the code, that it ended) is kept for ten minutes, so a late page can still say so. Nothing here
 * is logged.
 */

export const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
export const MAX_EVENTS = 200;
/** How long the fact that a room ended is kept, after it ended or expired. */
export const TOMBSTONE_MS = 10 * 60 * 1000;
/** One visitor's session can have this many rooms open; opening another ends its oldest. */
export const MAX_ROOMS_PER_OWNER = 3;
const MAX_ROOMS = 1000;
/** One session can make this many rooms in an hour; the 11th waits. Ending the oldest to open a new one is not a way round it. */
export const MAX_ROOMS_CREATED_PER_HOUR = 10;
const CREATE_WINDOW_MS = 60 * 60 * 1000;
/** The in-memory store looks through its rooms for old ones at most this often when read from or written to. */
const SWEEP_EVERY_MS = 30_000;

/** Letters and digits that cannot be mistaken for each other when read aloud or copied: no 0, O, 1, I, L. */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;

export type PartnerEventType = "caption" | "spoken" | "typing" | "ended" | "from_partner" | "paused";

export interface PartnerEvent {
  t: PartnerEventType;
  text?: string;
  at: number;
}

/** An event as kept: `seq` rises with each one in a room, so a reader can ask for what is newer. */
export interface StoredEvent extends PartnerEvent {
  seq: number;
}

/**
 * `hostToken` is held by the person's device (publishing, ending, receiving what the other person
 * types). `partnerKey` is in the link the QR code holds and is all the other person's phone needs.
 * `owner` (a hash of the session that made the room) and `paused` (off the record is on) are set by the store.
 */
export interface Room {
  code: string;
  hostToken: string;
  createdAt: number;
  endedAt?: number;
  partnerKey: string;
  owner?: string;
  paused?: boolean;
}

export function isEnded(room: Room, now: number): boolean {
  return room.endedAt !== undefined || now - room.createdAt >= ROOM_TTL_MS;
}

export interface RoomStore {
  readonly kind: "memory" | "upstash";
  now(): number;
  /**
   * A new room, or null when the store is full or this owner has made 10 rooms in the last hour. With an
   * `owner`, that owner's oldest room ends when it already has three.
   */
  create(owner?: string): Promise<Room | null>;
  /** The room, or null when there is none (never made, or its tombstone is gone). An ended or expired room is returned as such. */
  get(code: string): Promise<Room | null>;
  /** Adds an event, stamped now. Null when the room does not exist, has ended or has expired. */
  append(code: string, event: { t: PartnerEventType; text?: string }): Promise<StoredEvent | null>;
  /**
   * What is newer than `afterSeq`, oldest first: the spoken and typed-in lines (the newest 200), and
   * the newest caption, typing and paused signal. Nothing at all once the room has ended or expired.
   */
  read(code: string, afterSeq: number): Promise<StoredEvent[]>;
  /** Ends a room (idempotent) and deletes what was said in it. False when there is no such room. */
  end(code: string): Promise<boolean>;
  /** Resolves when an event newer than `afterSeq` may be there, the room ended, after `ms`, or when `signal` aborts. */
  wait(code: string, afterSeq: number, ms: number, signal?: AbortSignal): Promise<void>;
}

const token = () => randomBytes(18).toString("base64url");

function newCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

/** When a room's tombstone is no longer needed: ten minutes after it ended, or after it expired. */
const forgetAt = (room: Room) => (room.endedAt ?? room.createdAt + ROOM_TTL_MS) + TOMBSTONE_MS;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", done, { once: true });
  });
}

interface MemoryRoom {
  room: Room;
  seq: number;
  log: StoredEvent[];
  caption?: StoredEvent;
  typing?: StoredEvent;
  paused?: StoredEvent;
  /** What was said has been deleted (the room ended or was seen to have expired). */
  purged: boolean;
  waiters: Set<() => void>;
}

export function memoryRoomStore(opts: { now?: () => number; maxRooms?: number } = {}): RoomStore {
  const now = opts.now ?? Date.now;
  const maxRooms = opts.maxRooms ?? MAX_ROOMS;
  const rooms = new Map<string, MemoryRoom>();
  /** Rooms made per owner in the current hour, counted from the first one. */
  const made = new Map<string, { count: number; until: number }>();
  let lastSweep = now();

  const purge = (r: MemoryRoom) => {
    r.log = [];
    r.caption = r.typing = r.paused = undefined;
    r.purged = true;
  };
  const wake = (r: MemoryRoom) => {
    for (const w of [...r.waiters]) w();
  };
  /** A room, after dropping its words if it has ended or expired, and forgetting it when even its tombstone is old. */
  const find = (code: string) => {
    const r = rooms.get(code);
    if (!r) return undefined;
    if (now() >= forgetAt(r.room)) {
      rooms.delete(code);
      wake(r);
      return undefined;
    }
    if (!r.purged && isEnded(r.room, now())) {
      purge(r);
      r.seq++;
      wake(r);
    }
    return r;
  };
  const sweep = () => {
    for (const code of [...rooms.keys()]) find(code);
    for (const [owner, w] of made) if (w.until <= now()) made.delete(owner);
    lastSweep = now();
  };
  /** Reads and writes sweep too, so a room nobody asks about again does not keep its tombstone for ever. */
  const sweepIfDue = () => {
    if (now() - lastSweep >= SWEEP_EVERY_MS) sweep();
  };

  const store: RoomStore = {
    kind: "memory",
    now,
    async create(owner) {
      sweep();
      // A room that has ended is only a tombstone: it does not use up a place.
      if ([...rooms.values()].filter((r) => !isEnded(r.room, now())).length >= maxRooms) return null;
      if (owner) {
        const w = made.get(owner);
        if (w && w.until > now() && w.count >= MAX_ROOMS_CREATED_PER_HOUR) return null;
        const mine = [...rooms.values()].filter((r) => r.room.owner === owner && !isEnded(r.room, now())).sort((a, b) => a.room.createdAt - b.room.createdAt);
        for (const r of mine.slice(0, Math.max(0, mine.length - (MAX_ROOMS_PER_OWNER - 1)))) await store.end(r.room.code);
      }
      let code = newCode();
      while (rooms.has(code)) code = newCode();
      const room: Room = { code, hostToken: token(), partnerKey: token(), createdAt: now(), ...(owner ? { owner } : {}) };
      rooms.set(code, { room, seq: 0, log: [], purged: false, waiters: new Set() });
      if (owner) {
        const w = made.get(owner);
        if (w && w.until > now()) w.count++;
        else made.set(owner, { count: 1, until: now() + CREATE_WINDOW_MS });
      }
      return { ...room };
    },
    async get(code) {
      sweepIfDue();
      const r = find(code);
      return r ? { ...r.room, ...(r.paused?.text === "on" ? { paused: true } : {}) } : null;
    },
    async append(code, event) {
      sweepIfDue();
      const r = find(code);
      if (!r || isEnded(r.room, now())) return null;
      const stored: StoredEvent = { ...event, at: now(), seq: ++r.seq };
      if (stored.t === "caption") r.caption = stored;
      else if (stored.t === "typing") r.typing = stored;
      else if (stored.t === "paused") r.paused = stored;
      else r.log = [...r.log, stored].slice(-MAX_EVENTS);
      wake(r);
      return { ...stored };
    },
    async read(code, afterSeq) {
      sweepIfDue();
      const r = find(code);
      if (!r || r.purged) return [];
      return [...r.log, ...[r.caption, r.typing, r.paused].filter((e): e is StoredEvent => e !== undefined)].filter((e) => e.seq > afterSeq).sort((a, b) => a.seq - b.seq);
    },
    async end(code) {
      const r = find(code);
      if (!r) return false;
      if (r.room.endedAt === undefined) r.room.endedAt = now();
      if (!r.purged) {
        purge(r);
        r.seq++;
        wake(r);
      }
      return true;
    },
    async wait(code, afterSeq, ms, signal) {
      const r = find(code);
      if (!r || r.seq > afterSeq || signal?.aborted) return;
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          r.waiters.delete(done);
          signal?.removeEventListener("abort", done);
          resolve();
        };
        const timer = setTimeout(done, ms);
        r.waiters.add(done);
        signal?.addEventListener("abort", done, { once: true });
      });
    },
  };
  return store;
}

const UPSTASH_TIMEOUT_MS = 2500;
/** Upstash has no way to wake a reader, so a waiting stream looks again this often. */
const UPSTASH_POLL_MS = 1000;

/**
 * Adds one event to a room in a single step, so a room that ended a moment ago can't get one and the
 * numbering can't tear: it does nothing unless the room exists, has not ended and has not expired.
 * KEYS: room, seq, lines, caption, typing, paused. ARGV: type, time, text ("" for none), expiry
 * (epoch seconds, the room's end of life: never later), lines to keep, now (ms), life of a room (ms).
 * Returns the event's number, or 0 when nothing was added.
 */
export const APPEND_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local room = cjson.decode(raw)
if room.endedAt then return 0 end
if tonumber(ARGV[6]) - room.createdAt >= tonumber(ARGV[7]) then return 0 end
local seq = redis.call('INCR', KEYS[2])
local ev = {t = ARGV[1], at = tonumber(ARGV[2]), seq = seq}
if ARGV[3] ~= '' then ev.text = ARGV[3] end
local json = cjson.encode(ev)
local target = nil
if ARGV[1] == 'caption' then target = KEYS[4]
elseif ARGV[1] == 'typing' then target = KEYS[5]
elseif ARGV[1] == 'paused' then target = KEYS[6] end
if target then
  redis.call('SET', target, json)
else
  redis.call('RPUSH', KEYS[3], json)
  redis.call('LTRIM', KEYS[3], -tonumber(ARGV[5]), -1)
end
for i = 2, 6 do redis.call('EXPIREAT', KEYS[i], ARGV[4]) end
return seq
`;

/** Rooms in Upstash Redis over its REST API (no SDK): one key for the room and one each for the counter, the lines, the caption, the typing signal and the paused signal. */
export function upstashRoomStore(baseUrl: string, authToken: string, opts: { now?: () => number; fetchImpl?: typeof fetch } = {}): RoomStore {
  const now = opts.now ?? Date.now;
  const fetchImpl = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const endpoint = `${baseUrl.replace(/\/+$/, "")}/pipeline`;
  const key = (code: string, part?: string) => `onbeat:partner:${code}${part ? `:${part}` : ""}`;
  const ownerKey = (owner: string) => `onbeat:partner:owner:${owner}`;
  const madeKey = (owner: string) => `onbeat:partner:made:${owner}`;
  /** Epoch seconds: a room's words go at the end of its two hours at the latest, whatever is done to them. */
  const lifeEnd = (room: Room) => Math.ceil((room.createdAt + ROOM_TTL_MS) / 1000);
  const tombstoneEnd = (room: Room) => Math.ceil((room.createdAt + ROOM_TTL_MS + TOMBSTONE_MS) / 1000);

  async function pipeline(commands: string[][]): Promise<unknown[]> {
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: { authorization: `Bearer ${authToken}`, "content-type": "application/json" },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(UPSTASH_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`upstash ${res.status}`);
    const out = (await res.json()) as { result?: unknown; error?: unknown }[];
    if (!Array.isArray(out) || out.some((o) => o?.error)) throw new Error("upstash refused a command");
    return out.map((o) => o.result);
  }
  const parse = <T>(raw: unknown): T | null => {
    if (typeof raw !== "string") return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  };
  const getRoom = async (code: string) => {
    const [raw, paused] = await pipeline([["GET", key(code)], ["GET", key(code, "pau")]]);
    const room = parse<Room>(raw);
    return room ? { ...room, ...(parse<StoredEvent>(paused)?.text === "on" ? { paused: true } : {}) } : null;
  };

  const store: RoomStore = {
    kind: "upstash",
    now,
    async create(owner) {
      if (owner) {
        // Ten rooms an hour for one session, counted from its first. The window forgets itself.
        const [, count] = await pipeline([["SET", madeKey(owner), "0", "EX", String(CREATE_WINDOW_MS / 1000), "NX"], ["INCR", madeKey(owner)]]);
        if (typeof count === "number" && count > MAX_ROOMS_CREATED_PER_HOUR) return null;
        const [codes] = await pipeline([["LRANGE", ownerKey(owner), "0", "-1"]]);
        const live: Room[] = [];
        for (const code of Array.isArray(codes) ? codes : []) {
          const room = typeof code === "string" ? await getRoom(code) : null;
          if (room && !isEnded(room, now())) live.push(room);
        }
        for (const old of live.slice(0, Math.max(0, live.length - (MAX_ROOMS_PER_OWNER - 1)))) await store.end(old.code);
      }
      for (let attempt = 0; attempt < 5; attempt++) {
        const room: Room = { code: newCode(), hostToken: token(), partnerKey: token(), createdAt: now(), ...(owner ? { owner } : {}) };
        const [set] = await pipeline([["SET", key(room.code), JSON.stringify(room), "EXAT", String(tombstoneEnd(room)), "NX"]]);
        if (set !== "OK") continue;
        if (owner) await pipeline([["RPUSH", ownerKey(owner), room.code], ["LTRIM", ownerKey(owner), "-10", "-1"], ["EXPIREAT", ownerKey(owner), String(tombstoneEnd(room))]]);
        return room;
      }
      return null;
    },
    get: getRoom,
    async append(code, event) {
      const room = await getRoom(code);
      if (!room || isEnded(room, now())) return null;
      const seq = (
        await pipeline([
          [
            "EVAL",
            APPEND_SCRIPT,
            "6",
            key(code),
            key(code, "seq"),
            key(code, "log"),
            key(code, "cap"),
            key(code, "typ"),
            key(code, "pau"),
            event.t,
            String(now()),
            event.text ?? "",
            String(lifeEnd(room)),
            String(MAX_EVENTS),
            String(now()),
            String(ROOM_TTL_MS),
          ],
        ])
      )[0];
      return typeof seq === "number" && seq > 0 ? { ...event, at: now(), seq } : null;
    },
    async read(code, afterSeq) {
      const [log, cap, typ, pau] = await pipeline([["LRANGE", key(code, "log"), "0", "-1"], ["GET", key(code, "cap")], ["GET", key(code, "typ")], ["GET", key(code, "pau")]]);
      const events = [...(Array.isArray(log) ? log.map((l) => parse<StoredEvent>(l)) : []), parse<StoredEvent>(cap), parse<StoredEvent>(typ), parse<StoredEvent>(pau)];
      return events.filter((e): e is StoredEvent => e !== null && e.seq > afterSeq).sort((a, b) => a.seq - b.seq);
    },
    async end(code) {
      const room = await getRoom(code);
      if (!room) return false;
      if (room.endedAt !== undefined) return true;
      const endedAt = now();
      const { paused: _paused, ...kept } = room;
      void _paused;
      // The tombstone lasts ten minutes, and never past the end of the room's own life plus its tombstone.
      const until = Math.min(tombstoneEnd(room), Math.ceil((endedAt + TOMBSTONE_MS) / 1000));
      await pipeline([
        ["SET", key(code), JSON.stringify({ ...kept, endedAt }), "EXAT", String(until)],
        ["DEL", key(code, "log"), key(code, "cap"), key(code, "typ"), key(code, "pau"), key(code, "seq")],
      ]);
      return true;
    },
    async wait(code, afterSeq, ms, signal) {
      const until = Date.now() + ms;
      for (;;) {
        if (signal?.aborted) return;
        const [seq, raw] = await pipeline([["GET", key(code, "seq")], ["GET", key(code)]]);
        const room = parse<Room>(raw);
        if (!room || isEnded(room, now()) || Number(seq ?? 0) > afterSeq) return;
        const left = until - Date.now();
        if (left <= 0) return;
        await sleep(Math.min(left, UPSTASH_POLL_MS), signal);
      }
    },
  };
  return store;
}

const STORE = Symbol.for("onbeat.partnerRooms");
type Shared = { key: string; store: RoomStore };
let warnedRelay = false;

/**
 * The process's room store. Kept on globalThis because the host and partner routes are separate
 * bundles that would otherwise each get their own (empty) memory.
 */
export function roomStore(env: Record<string, string | undefined> = process.env): RoomStore {
  const url = env.UPSTASH_REDIS_REST_URL;
  const authToken = env.UPSTASH_REDIS_REST_TOKEN;
  const configured = !!url && !!authToken;
  const wanted = env.PARTNER_RELAY === "memory" ? "memory" : env.PARTNER_RELAY === "upstash" || configured ? "upstash" : "memory";
  const kind = wanted === "upstash" && configured ? "upstash" : "memory";
  const key = kind === "upstash" ? `upstash:${url}` : "memory";

  if (wanted === "upstash" && !configured && !warnedRelay) {
    warnedRelay = true;
    console.warn("PARTNER_RELAY is upstash but the Upstash settings are missing; partner rooms are kept in this server's memory.");
  }
  const g = globalThis as unknown as Record<symbol, Shared | undefined>;
  if (g[STORE]?.key === key) return g[STORE].store;
  const store = kind === "upstash" ? upstashRoomStore(url!, authToken!) : memoryRoomStore();
  g[STORE] = { key, store };
  return store;
}

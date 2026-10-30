import { randomBytes, randomInt } from "node:crypto";

/**
 * Rooms for the partner view: the person shares a QR code, the other person's phone shows live
 * captions and the person's lines, and can type a line back. A room lives in this process's memory,
 * or in Upstash Redis when its two variables are set (PARTNER_RELAY=memory|upstash picks one
 * explicitly). Rooms last two hours at most and keep at most 200 lines. Nothing here is logged.
 */

export const ROOM_TTL_MS = 2 * 60 * 60 * 1000;
export const MAX_EVENTS = 200;
/** An ended or expired room is still answered (as ended) this long after it expired, then forgotten. */
const RETAIN_MS = 60 * 60 * 1000;
const MAX_ROOMS = 1000;

/** Letters and digits that cannot be mistaken for each other when read aloud or copied: no 0, O, 1, I, L. */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;

export type PartnerEventType = "caption" | "spoken" | "typing" | "ended" | "from_partner";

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
 */
export interface Room {
  code: string;
  hostToken: string;
  createdAt: number;
  endedAt?: number;
  partnerKey: string;
}

export function isEnded(room: Room, now: number): boolean {
  return room.endedAt !== undefined || now - room.createdAt >= ROOM_TTL_MS;
}

export interface RoomStore {
  readonly kind: "memory" | "upstash";
  now(): number;
  /** A new room, or null when the store is full. */
  create(): Promise<Room | null>;
  get(code: string): Promise<Room | null>;
  /** Adds an event, stamped now. Null when the room does not exist, has ended or has expired. */
  append(code: string, event: { t: PartnerEventType; text?: string }): Promise<StoredEvent | null>;
  /**
   * What is newer than `afterSeq`, oldest first: the spoken and typed-in lines (the newest 200), and
   * the newest caption and typing signal. Older captions are not kept; they were replaced.
   */
  read(code: string, afterSeq: number): Promise<StoredEvent[]>;
  /** Ends a room (idempotent). False when there is no such room. */
  end(code: string): Promise<boolean>;
  /** Resolves when an event newer than `afterSeq` may be there, after `ms`, or when `signal` aborts. */
  wait(code: string, afterSeq: number, ms: number, signal?: AbortSignal): Promise<void>;
}

const token = () => randomBytes(18).toString("base64url");

function newCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

/** Caption and typing are signals: only the newest matters. Everything else is a line. */
const isSignal = (t: PartnerEventType) => t === "caption" || t === "typing";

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
  waiters: Set<() => void>;
}

export function memoryRoomStore(opts: { now?: () => number; maxRooms?: number } = {}): RoomStore {
  const now = opts.now ?? Date.now;
  const maxRooms = opts.maxRooms ?? MAX_ROOMS;
  const rooms = new Map<string, MemoryRoom>();

  const forgetOld = () => {
    const t = now();
    for (const [code, r] of rooms) if (t - r.room.createdAt >= ROOM_TTL_MS + RETAIN_MS) rooms.delete(code);
  };
  const find = (code: string) => {
    const r = rooms.get(code);
    if (r && now() - r.room.createdAt >= ROOM_TTL_MS + RETAIN_MS) {
      rooms.delete(code);
      return undefined;
    }
    return r;
  };
  const wake = (r: MemoryRoom) => {
    for (const w of [...r.waiters]) w();
  };

  return {
    kind: "memory",
    now,
    async create() {
      if (rooms.size >= maxRooms) forgetOld();
      if (rooms.size >= maxRooms) return null;
      let code = newCode();
      while (rooms.has(code)) code = newCode();
      const room: Room = { code, hostToken: token(), partnerKey: token(), createdAt: now() };
      rooms.set(code, { room, seq: 0, log: [], waiters: new Set() });
      return { ...room };
    },
    async get(code) {
      const r = find(code);
      return r ? { ...r.room } : null;
    },
    async append(code, event) {
      const r = find(code);
      if (!r || isEnded(r.room, now())) return null;
      const stored: StoredEvent = { ...event, at: now(), seq: ++r.seq };
      if (stored.t === "caption") r.caption = stored;
      else if (stored.t === "typing") r.typing = stored;
      else r.log = [...r.log, stored].slice(-MAX_EVENTS);
      wake(r);
      return { ...stored };
    },
    async read(code, afterSeq) {
      const r = find(code);
      if (!r) return [];
      return [...r.log, ...(r.caption ? [r.caption] : []), ...(r.typing ? [r.typing] : [])].filter((e) => e.seq > afterSeq).sort((a, b) => a.seq - b.seq);
    },
    async end(code) {
      const r = find(code);
      if (!r) return false;
      if (r.room.endedAt === undefined) {
        r.room.endedAt = now();
        r.log = [...r.log, { t: "ended" as const, at: now(), seq: ++r.seq }].slice(-MAX_EVENTS);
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
}

const UPSTASH_TIMEOUT_MS = 2500;
/** Upstash has no way to wake a reader, so a waiting stream looks again this often. */
const UPSTASH_POLL_MS = 1000;

/** Rooms in Upstash Redis over its REST API (no SDK): one key for the room and one each for the counter, the lines, the caption and the typing signal. */
export function upstashRoomStore(baseUrl: string, authToken: string, opts: { now?: () => number; fetchImpl?: typeof fetch } = {}): RoomStore {
  const now = opts.now ?? Date.now;
  const fetchImpl = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const endpoint = `${baseUrl.replace(/\/+$/, "")}/pipeline`;
  const ttlSeconds = Math.ceil((ROOM_TTL_MS + RETAIN_MS) / 1000);
  const key = (code: string, part?: string) => `onbeat:partner:${code}${part ? `:${part}` : ""}`;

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
  const getRoom = async (code: string) => parse<Room>((await pipeline([["GET", key(code)]]))[0]);

  return {
    kind: "upstash",
    now,
    async create() {
      for (let attempt = 0; attempt < 5; attempt++) {
        const room: Room = { code: newCode(), hostToken: token(), partnerKey: token(), createdAt: now() };
        const [set] = await pipeline([["SET", key(room.code), JSON.stringify(room), "EX", String(ttlSeconds), "NX"]]);
        if (set === "OK") return room;
      }
      return null;
    },
    get: getRoom,
    async append(code, event) {
      const [raw, seq] = await pipeline([["GET", key(code)], ["INCR", key(code, "seq")]]);
      const room = parse<Room>(raw);
      if (!room || isEnded(room, now()) || typeof seq !== "number") return null;
      const stored: StoredEvent = { ...event, at: now(), seq };
      const json = JSON.stringify(stored);
      const ttl = String(ttlSeconds);
      await pipeline(
        isSignal(stored.t)
          ? [["SET", key(code, stored.t === "caption" ? "cap" : "typ"), json, "EX", ttl], ["EXPIRE", key(code, "seq"), ttl]]
          : [["RPUSH", key(code, "log"), json], ["LTRIM", key(code, "log"), String(-MAX_EVENTS), "-1"], ["EXPIRE", key(code, "log"), ttl], ["EXPIRE", key(code, "seq"), ttl]],
      );
      return stored;
    },
    async read(code, afterSeq) {
      const [log, cap, typ] = await pipeline([["LRANGE", key(code, "log"), "0", "-1"], ["GET", key(code, "cap")], ["GET", key(code, "typ")]]);
      const events = [...(Array.isArray(log) ? log.map((l) => parse<StoredEvent>(l)) : []), parse<StoredEvent>(cap), parse<StoredEvent>(typ)];
      return events.filter((e): e is StoredEvent => e !== null && e.seq > afterSeq).sort((a, b) => a.seq - b.seq);
    },
    async end(code) {
      const room = await getRoom(code);
      if (!room) return false;
      if (room.endedAt !== undefined) return true;
      const [seq] = await pipeline([["INCR", key(code, "seq")]]);
      if (typeof seq !== "number") throw new Error("upstash gave no number");
      const endedAt = now();
      const ended: Room = { ...room, endedAt };
      const ttl = String(ttlSeconds);
      await pipeline([
        ["SET", key(code), JSON.stringify(ended), "EX", ttl],
        ["RPUSH", key(code, "log"), JSON.stringify({ t: "ended", at: endedAt, seq } satisfies StoredEvent)],
        ["EXPIRE", key(code, "log"), ttl],
      ]);
      return true;
    },
    async wait(code, afterSeq, ms, signal) {
      const until = Date.now() + ms;
      for (;;) {
        if (signal?.aborted) return;
        const [seq] = await pipeline([["GET", key(code, "seq")]]);
        if (Number(seq ?? 0) > afterSeq) return;
        const left = until - Date.now();
        if (left <= 0) return;
        await sleep(Math.min(left, UPSTASH_POLL_MS), signal);
      }
    },
  };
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

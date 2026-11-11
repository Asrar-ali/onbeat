/**
 * Quotas for the API routes, counted per session id: a per-minute limit on every route and a daily
 * cap on every route that costs money or a model's time. Counts live in Upstash Redis (REST, no SDK) when its two
 * variables are set, so every server instance shares them; otherwise they are kept in this
 * process, as the route limiters always were.
 */

export type QuotaRoute = "suggest" | "transcribe" | "speak" | "speak-warm" | "voices" | "learn" | "assist" | "notes-from-document" | "warm" | "agent" | "keywords" | "document" | "partner" | "partner-room" | "partner-ip" | "feedback" | "report" | "health";

/**
 * The per-minute limits the routes set for themselves per address. The routes keep those (they
 * can't be reached around), and these count the same numbers per session.
 */
export const MINUTE_LIMITS: Record<QuotaRoute, number> = {
  suggest: 30,
  transcribe: 60,
  speak: 90,
  "speak-warm": 10,
  // The voice list is cached on the server; the settings screen asks once per visit.
  voices: 10,
  learn: 6,
  assist: 10,
  "notes-from-document": 5,
  warm: 10,
  agent: 30,
  keywords: 30,
  document: 10,
  // The person's device publishes captions as they come, a few a second while someone talks.
  partner: 600,
  // The other person's phone has no session. The room spends 60 a minute (counted by the route, only for a request with the right key) ...
  "partner-room": 60,
  // ... and any one address 120 a minute across all rooms, counted by the guard whether the key is right or not.
  "partner-ip": 120,
  // A person writes to us a few times at most; the day's cap below is the real limit.
  feedback: 5,
  // Error reports come from the app, a handful at most; a page that loops on an error must not flood the log.
  report: 20,
  // The health page is public and cheap, counted per address (an uptime monitor asks every minute or so).
  health: 60,
};

const DAILY_DEFAULTS = {
  suggest: 1500,
  speak: 600,
  // The voice wake-up is one tiny request per visit to the screen; 50 a day is far more than a person needs.
  "speak-warm": 50,
  // Counted per model step, not per message: one message can take up to 8 steps.
  agent: 300,
  feedback: 5,
  keywords: 600,
  document: 60,
  assist: 100,
  learn: 100,
  "notes-from-document": 30,
  transcribe: 2000,
} as const;
const DAILY_ENV = {
  suggest: "DAILY_SUGGEST_CAP",
  speak: "DAILY_SPEAK_CAP",
  "speak-warm": "DAILY_SPEAK_WARM_CAP",
  agent: "DAILY_AGENT_CAP",
  feedback: "DAILY_FEEDBACK_CAP",
  keywords: "DAILY_KEYWORDS_CAP",
  document: "DAILY_DOCUMENT_CAP",
  assist: "DAILY_ASSIST_CAP",
  learn: "DAILY_LEARN_CAP",
  "notes-from-document": "DAILY_NOTES_CAP",
  transcribe: "DAILY_TRANSCRIBE_CAP",
} as const;
type CappedRoute = keyof typeof DAILY_DEFAULTS;

const MINUTE_S = 60;
const DAY_S = 86_400;

type Env = Record<string, string | undefined>;

/** Counts hits per key. The count starts at 1 and the key forgets itself `ttlSeconds` after the first hit. */
export interface CounterStore {
  incr(key: string, ttlSeconds: number): Promise<number>;
}

export function memoryStore(now: () => number = Date.now): CounterStore {
  const entries = new Map<string, { count: number; until: number }>();
  return {
    async incr(key, ttlSeconds) {
      const t = now();
      let entry = entries.get(key);
      if (!entry || entry.until <= t) {
        entry = { count: 0, until: t + ttlSeconds * 1000 };
        entries.set(key, entry);
        if (entries.size > 5000) {
          for (const [k, e] of entries) if (e.until <= t) entries.delete(k);
          for (const k of entries.keys()) {
            if (entries.size <= 4000) break;
            entries.delete(k);
          }
        }
      }
      return ++entry.count;
    },
  };
}

const UPSTASH_TIMEOUT_MS = 1500;

/** Upstash over its REST API: SET key 0 EX ttl NX (start the window once), then INCR, in one round trip. */
export function upstashStore(baseUrl: string, token: string, fetchImpl: typeof fetch = fetch): CounterStore {
  const endpoint = `${baseUrl.replace(/\/+$/, "")}/pipeline`;
  return {
    async incr(key, ttlSeconds) {
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify([
          ["SET", key, "0", "EX", String(ttlSeconds), "NX"],
          ["INCR", key],
        ]),
        signal: AbortSignal.timeout(UPSTASH_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`upstash ${res.status}`);
      const out = (await res.json()) as { result?: unknown; error?: unknown }[];
      const count = out?.[1]?.result;
      if (typeof count !== "number") throw new Error("upstash gave no count");
      return count;
    },
  };
}

const sharedMemory = memoryStore();
let warnedUpstash = false;

/** The quota store did not answer and the route is one that costs money: it is refused rather than left uncounted. */
export class QuotaUnavailable extends Error {}

/**
 * Routes that cost real money or model time. When Upstash errors they are refused (503, paused) instead
 * of being counted per instance, where a loop of instances would each allow a full day. Replies, voice
 * and transcription fall back to counting in this instance, so talking never stops.
 */
const FAIL_CLOSED: ReadonlySet<QuotaRoute> = new Set<QuotaRoute>(["agent", "document", "assist", "learn", "notes-from-document"]);

/**
 * Upstash when both variables are set, otherwise this process's memory. A failed Upstash call is counted
 * in memory instead, or, with `failClosed`, throws QuotaUnavailable.
 */
export function counterStore(env: Env, fetchImpl?: typeof fetch, opts: { failClosed?: boolean } = {}): CounterStore {
  const url = env.UPSTASH_REDIS_REST_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return sharedMemory;
  const remote = upstashStore(url, token, fetchImpl);
  return {
    async incr(key, ttlSeconds) {
      try {
        return await remote.incr(key, ttlSeconds);
      } catch {
        if (opts.failClosed) throw new QuotaUnavailable();
        // A quota store that is down must not take replies down with it.
        if (!warnedUpstash) {
          warnedUpstash = true;
          console.warn("The quota store (Upstash) did not answer; counting in memory until it does.");
        }
        return sharedMemory.incr(key, ttlSeconds);
      }
    },
  };
}

/** The daily cap for a route, or null when it has none. */
export function dailyCap(route: QuotaRoute, env: Env = process.env): number | null {
  if (!(route in DAILY_DEFAULTS)) return null;
  const capped = route as CappedRoute;
  const value = env[DAILY_ENV[capped]];
  const n = value === undefined || value === "" ? NaN : Number(value);
  return Number.isInteger(n) && n >= 1 ? n : DAILY_DEFAULTS[capped];
}

/** A path as the router reads it (`/api/%73uggest` is `/api/suggest`); null when the encoding is broken. */
export function decodedPath(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

/** The other person's phone asks for /api/partner/<6 character room code>. */
const PARTNER_ROOM_PATH = /^\/api\/partner\/[A-Z0-9]{6}$/;

/** The room code in a partner path, or null. */
export function partnerRoomCode(url: URL): string | null {
  const path = decodedPath(url.pathname);
  return path !== null && PARTNER_ROOM_PATH.test(path) ? path.slice("/api/partner/".length) : null;
}

/** The quota route for an API path, or null for one that has no quota. */
export function quotaRoute(url: URL): QuotaRoute | null {
  const path = decodedPath(url.pathname);
  switch (path) {
    case "/api/suggest":
      return "suggest";
    case "/api/transcribe":
      return "transcribe";
    case "/api/speak":
      return url.searchParams.get("warm") === "1" ? "speak-warm" : "speak";
    case "/api/voices":
      return "voices";
    case "/api/learn":
      return "learn";
    case "/api/assist":
      return "assist";
    case "/api/notes-from-document":
      return "notes-from-document";
    case "/api/warm":
      return "warm";
    case "/api/keywords":
      return "keywords";
    case "/api/agent":
      return "agent";
    case "/api/document":
      return "document";
    case "/api/partner":
      return "partner";
    case "/api/feedback":
      return "feedback";
    case "/api/report":
      return "report";
    case "/api/health":
      return "health";
    default:
      return path !== null && PARTNER_ROOM_PATH.test(path) ? "partner-room" : null;
  }
}

export type QuotaResult = "ok" | "rate_limited" | "daily_cap" | "unavailable";

/**
 * Counts one request against a route's per-minute limit and, where it has one, its daily cap
 * (a day from the first request). Both counters see every request, so one the minute limit
 * refuses still uses up a little of the day.
 */
export async function checkQuota(
  route: QuotaRoute,
  key: string,
  opts: { env?: Env; fetchImpl?: typeof fetch; store?: CounterStore } = {},
): Promise<QuotaResult> {
  const env = opts.env ?? process.env;
  const store = opts.store ?? counterStore(env, opts.fetchImpl, { failClosed: FAIL_CLOSED.has(route) });
  const cap = dailyCap(route, env);
  try {
    const [perMinute, today] = await Promise.all([
      store.incr(`onbeat:min:${route}:${key}`, MINUTE_S),
      cap === null ? Promise.resolve(0) : store.incr(`onbeat:day:${route}:${key}`, DAY_S),
    ]);
    if (perMinute > MINUTE_LIMITS[route]) return "rate_limited";
    if (cap !== null && today > cap) return "daily_cap";
    return "ok";
  } catch (err) {
    if (err instanceof QuotaUnavailable) return "unavailable";
    throw err;
  }
}

/**
 * Charges one more model step to the agent's day. The request itself already paid for its first step
 * (checkQuota counts a request as one), so the runtime calls this before each step after the first.
 */
export async function chargeAgentStep(key: string, opts: { env?: Env; fetchImpl?: typeof fetch; store?: CounterStore } = {}): Promise<QuotaResult> {
  const env = opts.env ?? process.env;
  const store = opts.store ?? counterStore(env, opts.fetchImpl, { failClosed: true });
  const cap = dailyCap("agent", env)!;
  try {
    return (await store.incr(`onbeat:day:agent:${key}`, DAY_S)) > cap ? "daily_cap" : "ok";
  } catch (err) {
    if (err instanceof QuotaUnavailable) return "unavailable";
    throw err;
  }
}

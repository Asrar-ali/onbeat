/**
 * Quotas for the API routes, counted per session id: a per-minute limit on every route and a daily
 * cap on every route that costs money or a model's time. Counts live in Upstash Redis (REST, no SDK) when its two
 * variables are set, so every server instance shares them; otherwise they are kept in this
 * process, as the route limiters always were.
 */

export type QuotaRoute = "suggest" | "transcribe" | "speak" | "speak-warm" | "voices" | "captions-info" | "learn" | "assist" | "notes-from-document" | "warm" | "agent" | "keywords" | "document" | "partner" | "partner-room" | "partner-ip" | "feedback" | "report" | "health" | "access";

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
  // GET /api/transcribe only says which caption service is in use; the client asks once per visit.
  "captions-info": 10,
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
  // Entering the access code. The real limit is 10 per 10 minutes per address (see guard.ts); this is the least a route may declare.
  access: 10,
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

/**
 * The deployment-wide daily budget: one total per group of paid routes, shared by every session. The
 * defaults are sized for a pilot of about 20 people, roughly 20 times one session's daily cap (so every
 * participant could use a whole allowance); `0` in the variable removes the limit.
 *   suggest 30000 (20 x 1500), speak 12000 (20 x 600), agent 6000 model steps (20 x 300),
 *   document 1200 (20 x 60), transcribe 40000 (20 x 2000),
 *   other 16000 (keywords 600 + assist 100 + learn 100 + notes 30, about 830, times 20).
 */
export type GlobalGroup = "suggest" | "speak" | "agent" | "document" | "transcribe" | "other";
const GLOBAL_DEFAULTS: Record<GlobalGroup, number> = { suggest: 30_000, speak: 12_000, agent: 6_000, document: 1_200, transcribe: 40_000, other: 16_000 };
const GLOBAL_ENV: Record<GlobalGroup, string> = {
  suggest: "GLOBAL_DAILY_SUGGEST",
  speak: "GLOBAL_DAILY_SPEAK",
  agent: "GLOBAL_DAILY_AGENT_STEPS",
  document: "GLOBAL_DAILY_DOCUMENT",
  transcribe: "GLOBAL_DAILY_TRANSCRIBE",
  other: "GLOBAL_DAILY_OTHER",
};

/** The budget group a route spends from, or null when it has none (free or tiny routes). */
export function globalGroup(route: QuotaRoute): GlobalGroup | null {
  switch (route) {
    case "suggest":
    case "speak":
    case "agent":
    case "document":
    case "transcribe":
      return route;
    case "keywords":
    case "assist":
    case "learn":
    case "notes-from-document":
      return "other";
    default:
      return null;
  }
}

/** The group's daily total: the variable if it is a whole number (0 = no limit, returned as null), else the default. */
export function globalDailyCap(group: GlobalGroup, env: Env = process.env): number | null {
  const value = env[GLOBAL_ENV[group]];
  const n = value === undefined || value === "" ? NaN : Number(value);
  if (n === 0) return null;
  return Number.isInteger(n) && n >= 1 ? n : GLOBAL_DEFAULTS[group];
}

/** Counts one more use against the group's total for today (UTC); false when the total is already reached. */
async function withinGlobalBudget(route: QuotaRoute, store: CounterStore, env: Env, now: number): Promise<boolean> {
  const group = globalGroup(route);
  const cap = group === null ? null : globalDailyCap(group, env);
  if (group === null || cap === null) return true;
  const day = new Date(now).toISOString().slice(0, 10);
  return (await store.incr(`onbeat:gday:${group}:${day}`, DAY_S)) <= cap;
}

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

/**
 * The quota route for an API path, or null for one that has no quota. `method` matters for one path: a GET to
 * /api/transcribe only asks which caption service is in use, so it is not charged to the daily transcribe cap.
 */
export function quotaRoute(url: URL, method = "POST"): QuotaRoute | null {
  const path = decodedPath(url.pathname);
  switch (path) {
    case "/api/suggest":
      return "suggest";
    case "/api/transcribe":
      return method === "GET" ? "captions-info" : "transcribe";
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
    case "/api/access":
      return "access";
    default:
      return path !== null && PARTNER_ROOM_PATH.test(path) ? "partner-room" : null;
  }
}

export type QuotaResult = "ok" | "rate_limited" | "daily_cap" | "unavailable";

/**
 * Counts one request against a route's per-minute limit and, where it has one, its daily cap
 * (a day from the first request). `dailyKey` counts the day under another key than the minute (a person's access code instead of the session). Both counters see every request, so one the minute limit
 * refuses still uses up a little of the day.
 */
export async function checkQuota(
  route: QuotaRoute,
  key: string,
  opts: { env?: Env; fetchImpl?: typeof fetch; store?: CounterStore; now?: () => number; dailyKey?: string } = {},
): Promise<QuotaResult> {
  const env = opts.env ?? process.env;
  const store = opts.store ?? counterStore(env, opts.fetchImpl, { failClosed: FAIL_CLOSED.has(route) });
  const cap = dailyCap(route, env);
  try {
    const [perMinute, today] = await Promise.all([
      store.incr(`onbeat:min:${route}:${key}`, MINUTE_S),
      cap === null ? Promise.resolve(0) : store.incr(`onbeat:day:${route}:${opts.dailyKey ?? key}`, DAY_S),
    ]);
    if (perMinute > MINUTE_LIMITS[route]) return "rate_limited";
    if (cap !== null && today > cap) return "daily_cap";
    // Only a request the session accepted spends the deployment's budget.
    if (!(await withinGlobalBudget(route, store, env, (opts.now ?? Date.now)()))) return "daily_cap";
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
export async function chargeAgentStep(key: string, opts: { env?: Env; fetchImpl?: typeof fetch; store?: CounterStore; now?: () => number } = {}): Promise<QuotaResult> {
  const env = opts.env ?? process.env;
  const store = opts.store ?? counterStore(env, opts.fetchImpl, { failClosed: true });
  const cap = dailyCap("agent", env)!;
  try {
    if ((await store.incr(`onbeat:day:agent:${key}`, DAY_S)) > cap) return "daily_cap";
    return (await withinGlobalBudget("agent", store, env, (opts.now ?? Date.now)())) ? "ok" : "daily_cap";
  } catch (err) {
    if (err instanceof QuotaUnavailable) return "unavailable";
    throw err;
  }
}

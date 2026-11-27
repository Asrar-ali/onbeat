import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { counterStore, type CounterStore } from "./quota";
import { ipLimitFactor } from "./rate-limit";

export const SESSION_COOKIE = "onbeat_s";

const DAY_MS = 86_400_000;
/** How long a cookie lasts from the moment it is issued. */
export const SESSION_TTL_MS = 7 * DAY_MS;
/** The guard re-issues the cookie once less than this is left, so an open tab keeps its session. */
export const REFRESH_BELOW_MS = 3.5 * DAY_MS;

export interface Session {
  /** Random and opaque; quotas are counted per id. */
  id: string;
  /** Epoch milliseconds. */
  expires: number;
  /** Set when the visitor entered the access code: an HMAC of that code (see `accessTag`), never the code. */
  access?: string;
  /** Set when the visitor entered a personal code: that code's label (see `accessEntries`). Absent for the shared ACCESS_CODE. */
  label?: string;
}

/** Labels of personal access codes: 1 to 24 characters of a-z, 0-9, underscore and hyphen. */
export const CODE_LABEL_PATTERN = /^[a-z0-9_-]{1,24}$/;

const ACCESS_TAG_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
const MIN_SECRET_LENGTH = 16;
const DEV_STATE = Symbol.for("onbeat.devSession");
type DevState = { secret?: string; warned?: boolean };

/**
 * The key cookies are signed with. In development without SESSION_SECRET a random key lives as long
 * as the process (cookies stop working when the server restarts), with one warning. In production
 * a missing key returns null: a per-instance random key would make cookies fail at random across
 * instances, so nothing is signed or accepted until the key is set.
 */
export function sessionSecret(env: NodeJS.ProcessEnv = process.env): string | null {
  // A short secret could be guessed from a cookie, so it counts as missing.
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= MIN_SECRET_LENGTH) return env.SESSION_SECRET;
  // Kept on globalThis so hot reloads in development don't invalidate every cookie.
  const g = globalThis as unknown as Record<symbol, DevState | undefined>;
  const state = (g[DEV_STATE] ??= {});
  const first = !state.warned;
  state.warned = true;
  if (env.NODE_ENV === "production") {
    if (first) console.error("SESSION_SECRET is missing or shorter than 16 characters: no session cookie is issued and the API routes refuse every request. Set it to a random string of 32 or more characters.");
    return null;
  }
  state.secret ??= randomBytes(32).toString("base64url");
  if (first) console.warn("SESSION_SECRET is missing or shorter than 16 characters: using a random secret that lasts until this server restarts.");
  return state.secret;
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function encode(session: Session, secret: string): string {
  const payload = Buffer.from(`${session.id}.${session.expires}${session.access ? `.${session.access}${session.label ? `.${session.label}` : ""}` : ""}`).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

/** A new session that lasts 7 days from `now`. Throws when there is no secret to sign it with. */
export function createSession(now: number = Date.now(), id: string = randomBytes(16).toString("base64url"), accessCode?: string, label?: string): { token: string; session: Session } {
  const secret = sessionSecret();
  if (!secret) throw new Error("SESSION_SECRET is not set");
  const session: Session = { id, expires: now + SESSION_TTL_MS, ...(accessCode ? { access: accessTag(accessCode, secret), ...(label ? { label } : {}) } : {}) };
  return { token: encode(session, secret), session };
}

/** The session a token carries, or null when it is missing, forged, malformed or expired. */
export function verifySession(token: string | undefined, now: number = Date.now()): Session | null {
  if (!token || token.length > 256) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  const secret = sessionSecret();
  if (!secret || !payload || !signature) return null;
  const expected = Buffer.from(sign(payload, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  // id.expires, id.expires.accessTag or id.expires.accessTag.label (none of them contains a dot).
  const fields = Buffer.from(payload, "base64url").toString().split(".");
  if (fields.length < 2 || fields.length > 4) return null;
  const [id, expiry, access, label] = fields;
  const expires = Number(expiry);
  if (!ID_PATTERN.test(id) || !Number.isSafeInteger(expires) || expires <= now) return null;
  if (access !== undefined && !ACCESS_TAG_PATTERN.test(access)) return null;
  if (label !== undefined && !CODE_LABEL_PATTERN.test(label)) return null;
  return access ? { id, expires, access, ...(label ? { label } : {}) } : { id, expires };
}

/** The same session with a fresh 7 days, or null when the token is invalid or more than 3.5 days remain. */
export function refreshSession(token: string | undefined, now: number = Date.now()): { token: string; session: Session } | null {
  const current = verifySession(token, now);
  if (!current || current.expires - now >= REFRESH_BELOW_MS) return null;
  const secret = sessionSecret();
  if (!secret) return null;
  const session: Session = { ...current, expires: now + SESSION_TTL_MS };
  return { token: encode(session, secret), session };
}

/** The label a session's usage is counted under, or undefined: its personal code's label, `shared` for the shared code. */
export function sessionCodeLabel(session: Session): string | undefined {
  return session.label ?? (session.access ? SHARED_LABEL : undefined);
}

/** The key a session's daily caps are counted under: its person's code (so a new browser doesn't reset the allowance), else its own id. */
export function dailyQuotaKey(session: Session): string {
  return session.label ? `code:${session.label}` : session.id;
}

export const SHARED_LABEL = "shared";
const MIN_CODE_LENGTH = 8;

export interface AccessEntry {
  label: string;
  /** What the tag is made from: the shared code as written, a personal code lowercased. */
  norm: string;
  /** True for a `label:code` entry (compared without regard to case), false for ACCESS_CODE. */
  personal: boolean;
}

type EnvLike = Record<string, string | undefined>;
/** The one log line for malformed ACCESS_CODES entries. `problems` hold only positions, well-formed labels and fixed words, never a code. */
export function accessProblemMessage(problems: string[]): string {
  return `ACCESS_CODES: ignored ${problems.length} malformed ${problems.length === 1 ? "entry" : "entries"}: ${problems.join("; ")}.`;
}

const parsedCache = new Map<string, AccessEntry[]>();

/**
 * Every code the deployment accepts: ACCESS_CODE (label `shared`) and the `label:code` pairs of ACCESS_CODES.
 * A malformed pair (no colon, a label that is not 1 to 24 of a-z 0-9 _ -, a code under 8 characters, a repeated
 * label or code, the label `shared`) is ignored, with one console.error per distinct setting that names only the
 * position and, when it is well formed, the label, never a code.
 */
export function accessEntries(env: EnvLike = process.env): AccessEntry[] {
  const shared = env.ACCESS_CODE?.trim();
  const raw = env.ACCESS_CODES?.trim() ?? "";
  const entries: AccessEntry[] = shared ? [{ label: SHARED_LABEL, norm: shared, personal: false }] : [];
  if (!raw) return entries;
  let personal = parsedCache.get(raw);
  if (!personal) {
    const found: AccessEntry[] = [];
    const problems: string[] = [];
    raw.split(",").forEach((part, index) => {
      const text = part.trim();
      if (!text) return;
      const position = index + 1;
      const colon = text.indexOf(":");
      const label = colon > 0 ? text.slice(0, colon).trim() : "";
      const code = colon > 0 ? text.slice(colon + 1).trim().toLowerCase() : "";
      const named = CODE_LABEL_PATTERN.test(label) ? ` (${label})` : "";
      if (colon < 0 || !CODE_LABEL_PATTERN.test(label)) problems.push(`entry ${position} is not label:code with a label of 1 to 24 of a-z 0-9 _ -`);
      else if (label === SHARED_LABEL) problems.push(`entry ${position}${named} uses the reserved label`);
      else if (code.length < MIN_CODE_LENGTH) problems.push(`entry ${position}${named} has a code under ${MIN_CODE_LENGTH} characters`);
      else if (found.some((e) => e.label === label)) problems.push(`entry ${position}${named} repeats a label`);
      else if (found.some((e) => e.norm === code)) problems.push(`entry ${position}${named} repeats another entry's code`);
      else found.push({ label, norm: code, personal: true });
    });
    if (problems.length) console.error(accessProblemMessage(problems));
    if (parsedCache.size > 20) parsedCache.clear();
    parsedCache.set(raw, found);
    personal = found;
  }
  return [...entries, ...personal];
}

/** True when the deployment asks for a code: ACCESS_CODE or ACCESS_CODES is set (even if every pair in it is malformed, so a typo locks the app instead of opening it). */
export function accessGateOn(env: EnvLike = process.env): boolean {
  return Boolean(env.ACCESS_CODE?.trim() || env.ACCESS_CODES?.trim());
}

/** The shared access code, or null when ACCESS_CODE is unset or blank. Use `accessGateOn` to ask whether a code is needed. */
export function accessCodeRequired(env: EnvLike = process.env): string | null {
  const code = env.ACCESS_CODE?.trim();
  return code ? code : null;
}

/** What a session carries to show the code was entered: an HMAC of the code under the session secret, cut to 32 characters. Changing the code or the secret changes it. */
function accessTag(code: string, secret: string): string {
  return sign(`access:${code}`, secret).slice(0, 32);
}

/** True when no code is asked for, or the session was made after its code (the current one for its label) was entered. */
export function hasAccess(session: Session, env: EnvLike = process.env): boolean {
  if (!accessGateOn(env)) return true;
  const secret = sessionSecret();
  if (!secret || !session.access) return false;
  const entry = accessEntries(env).find((e) => e.label === (session.label ?? SHARED_LABEL));
  if (!entry || (session.label === undefined) === entry.personal) return false;
  const expected = Buffer.from(accessTag(entry.norm, secret));
  const given = Buffer.from(session.access);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const digest = (v: string) => createHash("sha256").update(v).digest();

/** The entry whose code was typed, or null. Every code is compared, in constant time (both sides are hashed first, so length does not leak). */
export function matchAccessCode(entered: string, env: EnvLike = process.env): AccessEntry | null {
  const typed = entered.trim();
  const typedExact = digest(typed);
  const typedLower = digest(typed.toLowerCase());
  let found: AccessEntry | null = null;
  for (const entry of accessEntries(env)) {
    const same = timingSafeEqual(entry.personal ? typedLower : typedExact, digest(entry.norm));
    if (same && !found) found = entry;
  }
  return found;
}

/** Whether what was typed is an access code. */
export function accessCodeMatches(entered: string, env: EnvLike = process.env): boolean {
  return matchAccessCode(entered, env) !== null;
}

/** The cookie the page reads to know it should show the access card. Holds nothing secret. */
export const GATE_COOKIE = "onbeat_gate";
export function gateCookie(on: boolean, opts: { secure: boolean }): string {
  return `${GATE_COOKIE}=${on ? "1" : ""}; Path=/; Max-Age=${on ? SESSION_TTL_MS / 1000 : 0}; SameSite=Strict${opts.secure ? "; Secure" : ""}`;
}

/** The Set-Cookie value. Secure is off only for plain-http development. */
export function sessionCookie(token: string, opts: { secure: boolean }): string {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_TTL_MS / 1000}; HttpOnly; SameSite=Strict${opts.secure ? "; Secure" : ""}`;
}

export function readSessionCookie(cookieHeader: string | null | undefined): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === SESSION_COOKIE) return part.slice(eq + 1).trim();
  }
  return undefined;
}

const MINTS_PER_HOUR = 30;

/**
 * At most 30 new sessions per address per hour. A fresh session starts its quotas again, so this
 * is what keeps the daily caps meaningful. Counted in Upstash when it is set (shared by every
 * instance), else in this process. The count is kept under an HMAC of the address with the session
 * secret, so no address leaves the server and the stored key can't be turned back into one.
 */
export async function allowNewSession(
  ip: string,
  opts: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; store?: CounterStore } = {},
): Promise<boolean> {
  const secret = sessionSecret();
  if (!secret) return false;
  const store = opts.store ?? counterStore(opts.env ?? process.env, opts.fetchImpl);
  const count = await store.incr(`onbeat:mint:${sign(ip, secret)}`, 3600);
  return count <= MINTS_PER_HOUR * ipLimitFactor(opts.env ?? process.env);
}

const ACCESS_TRIES = 10;
const ACCESS_WINDOW_S = 600;

/** At most 10 tries at the access code per address in 10 minutes, wrong or right. Counted like new sessions: under an HMAC of the address. */
export async function allowAccessAttempt(
  ip: string,
  opts: { env?: Record<string, string | undefined>; fetchImpl?: typeof fetch; store?: CounterStore } = {},
): Promise<boolean> {
  const secret = sessionSecret();
  if (!secret) return false;
  const store = opts.store ?? counterStore(opts.env ?? process.env, opts.fetchImpl);
  return (await store.incr(`onbeat:access:${sign(ip, secret)}`, ACCESS_WINDOW_S)) <= ACCESS_TRIES;
}

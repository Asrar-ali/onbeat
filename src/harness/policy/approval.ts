import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { CounterStore } from "@/lib/server/quota";

/** How long the person has to say yes. Slow is fine; a yes from yesterday is not. */
export const APPROVAL_TTL_MS = 2 * 60 * 60_000;

/** The action a token is for. `sessionId` is the cookie session joined with the client's conversation id. */
export interface SignedAction {
  sessionId: string;
  actionId: string;
  tool: string;
  args: unknown;
}

/** JSON with object keys sorted at every level and undefined left out, so equal actions give equal text. */
export function canonicalJSON(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? "null" : canonicalJSON(v))).join(",")}]`;
  const entries = Object.keys(value)
    .sort()
    .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJSON((value as Record<string, unknown>)[k])}`);
  return `{${entries.join(",")}}`;
}

/**
 * HMAC-SHA256 over the session id and canonicalJSON({tool, args}): the exact action. The action id,
 * the expiry and whether the card warned about untrusted words are signed too, so a yes is good for
 * this one proposal, for a while, as it was shown.
 */
function mac(a: SignedAction, expires: number, warned: boolean, secret: string): string {
  const action = canonicalJSON({ tool: a.tool, args: a.args });
  const meta = canonicalJSON({ id: a.actionId, exp: expires, warned });
  return createHmac("sha256", secret).update(`${a.sessionId}${action}\n${meta}`).digest("base64url");
}

/** A token for `a`: "<expires>.<0|1 warned>.<mac>". */
export function signApproval(a: SignedAction & { warned?: boolean }, secret: string, now: number = Date.now()): string {
  const expires = now + APPROVAL_TTL_MS;
  const warned = a.warned === true;
  return `${expires}.${warned ? 1 : 0}.${mac(a, expires, warned, secret)}`;
}

export type Verified = { ok: true; warned: boolean; expires: number } | { ok: false };

/** Whether `token` was made by this server for exactly `a` and has not expired. Says nothing about reuse. */
export function verifyApproval(token: string, a: SignedAction, secret: string, now: number = Date.now()): Verified {
  const m = /^(\d{1,15})\.([01])\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!m) return { ok: false };
  const expires = Number(m[1]);
  const warned = m[2] === "1";
  if (!Number.isSafeInteger(expires) || expires <= now) return { ok: false };
  const expected = Buffer.from(mac(a, expires, warned, secret));
  const given = Buffer.from(m[3]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { ok: false };
  return { ok: true, warned, expires };
}

/**
 * True the first time a token is used, false after. Counted in the quota store (Upstash when it is
 * set up, so every server instance agrees), kept until the token would have expired anyway.
 */
export async function consumeApproval(token: string, expires: number, store: CounterStore, now: number = Date.now()): Promise<boolean> {
  const ttl = Math.max(1, Math.ceil((expires - now) / 1000));
  const key = `onbeat:approval:${createHash("sha256").update(token).digest("base64url")}`;
  return (await store.incr(key, ttl)) === 1;
}

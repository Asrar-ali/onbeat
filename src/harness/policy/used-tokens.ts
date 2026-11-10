/**
 * Which approval tokens have been used. Kept apart from the quota counters so nothing else can push
 * a used token out. With Upstash set up it is shared by every server instance, and an Upstash error
 * is an error (the action is refused), never a quiet fallback.
 */
export interface UsedTokens {
  /** True the first time `key` is marked; false after. Throws when it can't tell. */
  markUsed(key: string, ttlSeconds: number): Promise<boolean>;
}

/** In this process: a map that drops a token only once it would have expired anyway. */
export function memoryUsedTokens(now: () => number = Date.now): UsedTokens {
  const used = new Map<string, number>();
  let sweptAt = 0;
  return {
    async markUsed(key, ttlSeconds) {
      const t = now();
      if (t - sweptAt > 60_000) {
        sweptAt = t;
        for (const [k, until] of used) if (until <= t) used.delete(k);
      }
      const until = used.get(key);
      if (until !== undefined && until > t) return false;
      used.set(key, t + ttlSeconds * 1000);
      return true;
    },
  };
}

const UPSTASH_TIMEOUT_MS = 1500;

/** Upstash over REST: SET key 1 EX ttl NX answers "OK" the first time and null after. */
export function upstashUsedTokens(baseUrl: string, token: string, fetchImpl: typeof fetch = fetch): UsedTokens {
  const endpoint = `${baseUrl.replace(/\/+$/, "")}/pipeline`;
  return {
    async markUsed(key, ttlSeconds) {
      const res = await fetchImpl(endpoint, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify([["SET", key, "1", "EX", String(ttlSeconds), "NX"]]),
        signal: AbortSignal.timeout(UPSTASH_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`upstash ${res.status}`);
      const out = (await res.json()) as { result?: unknown; error?: unknown }[];
      const first = out?.[0];
      if (!first || first.error !== undefined) throw new Error("upstash gave no answer");
      if (first.result === "OK") return true;
      if (first.result === null) return false;
      throw new Error("upstash gave an unknown answer");
    },
  };
}

const shared = memoryUsedTokens();

/** Upstash when both of its variables are set, otherwise this process's own map. */
export function usedTokens(env: Record<string, string | undefined>, fetchImpl?: typeof fetch): UsedTokens {
  const url = env.UPSTASH_REDIS_REST_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? upstashUsedTokens(url, token, fetchImpl) : shared;
}

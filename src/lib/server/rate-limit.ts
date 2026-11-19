/**
 * Multiplies every per-address limit (IP_LIMIT_FACTOR, a whole number from 1 to 50, 1 when unset). A class on one
 * school network shares one address, so 30 phones would share a single person's 30 replies a minute. The
 * per-session limits and daily caps are not changed by this, so one session still can't use more than its share.
 */
export function ipLimitFactor(env: Record<string, string | undefined> = process.env): number {
  const n = Math.floor(Number(env.IP_LIMIT_FACTOR));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 50) : 1;
}

export function createRateLimiter(opts: { limit: number; windowMs: number; now?: () => number }) {
  const now = opts.now ?? Date.now;
  const hits = new Map<string, number[]>();
  return {
    check(key: string): boolean {
      const t = now();
      const recent = (hits.get(key) ?? []).filter((x) => t - x < opts.windowMs);
      if (recent.length >= opts.limit * ipLimitFactor()) {
        hits.set(key, recent);
        return false;
      }
      recent.push(t);
      hits.set(key, recent);
      if (hits.size > 5000) {
        for (const k of hits.keys()) {
          hits.delete(k);
          if (hits.size <= 4000) break;
        }
      }
      return true;
    },
  };
}

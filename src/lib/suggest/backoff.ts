import { SuggestUnavailableError } from "./client";

export type ReplyService = "ok" | "offline";

/** Failures in a row before replies count as offline (C9). */
export const FAILURES_BEFORE_OFFLINE = 2;
const FIRST_RETRY_MS = 5_000;
const MAX_RETRY_MS = 60_000;

/**
 * Whether the reply service answers. After FAILURES_BEFORE_OFFLINE failures in a row, or one
 * while the browser is offline, replies are offline and are tried again after 5 s, 10 s, 20 s,
 * 40 s, then every 60 s. One answer brings them back and starts the count over.
 */
export class ReplyBackoff {
  private failures = 0;
  private retries = 0;
  private offline = false;

  get state(): ReplyService {
    return this.offline ? "offline" : "ok";
  }

  /** A request failed. Returns how long to wait before trying again, or null while replies still count as working. */
  failed(browserOffline = false): number | null {
    this.failures++;
    if (browserOffline || this.failures >= FAILURES_BEFORE_OFFLINE) this.offline = true;
    if (!this.offline) return null;
    return Math.min(FIRST_RETRY_MS * 2 ** this.retries++, MAX_RETRY_MS);
  }

  succeeded(): void {
    this.failures = 0;
    this.retries = 0;
    this.offline = false;
  }
}

/**
 * The reply service is down or turning us away: no answer, a server error (including a
 * paused service), rate limited, or no session. A refused request (400, 403, 413) is a
 * problem with that request, not the service, so it doesn't count.
 */
export function isOutage(err: unknown): boolean {
  if (!(err instanceof SuggestUnavailableError)) return false;
  const { status } = err;
  return status === undefined || status >= 500 || status === 429 || status === 401;
}

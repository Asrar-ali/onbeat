import { timingSafeEqual } from "node:crypto";

/** Compares two secrets without telling how many leading characters matched. */
export function sameSecret(given: string | null | undefined, actual: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The event number a stream continues from: Last-Event-ID on a browser's own reconnect, or `after` when the page opened it again. */
export function resumeFrom(request: Request): number {
  const n = Number(request.headers.get("last-event-id") ?? new URL(request.url).searchParams.get("after"));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

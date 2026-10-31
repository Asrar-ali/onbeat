import { timingSafeEqual } from "node:crypto";

/** Compares two secrets without telling how many leading characters matched. */
export function sameSecret(given: string | null | undefined, actual: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The event number a stream continues from: the Last-Event-ID the other end sends when it reconnects. */
export function resumeFrom(request: Request): number {
  const n = Number(request.headers.get("last-event-id"));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

/**
 * The request's body as text, or null when it is longer than `max` bytes. The length is counted as
 * it is read, so a request with no Content-Length (or a false one) can't make the server hold more.
 */
export async function readBounded(request: Request, max: number): Promise<string | null> {
  if (Number(request.headers.get("content-length")) > max) return null;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

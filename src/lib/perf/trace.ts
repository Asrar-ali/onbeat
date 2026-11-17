/**
 * A timeline of what the page did and when, for finding where the time goes between the other
 * person's last word and the replies on screen, and between a tap and the voice. It records only
 * when `localStorage["onbeat:trace"]` is "1" (a measuring session turns it on), keeps only a name,
 * a time and numbers, never any words, and leaves nothing behind when off.
 */
export interface TraceEntry {
  name: string;
  /** ms since epoch. */
  at: number;
  /** Numbers only: lengths, durations, counts. */
  n?: Record<string, number>;
}

const KEY = "onbeat:trace";
const KEEP = 400;

let on: boolean | null = null;

function enabled(): boolean {
  if (on !== null) return on;
  try {
    on = typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "1";
  } catch {
    on = false;
  }
  return on;
}

/** Notes that `name` happened now. A no-op unless tracing is on. */
export function trace(name: string, n?: Record<string, number>): void {
  if (!enabled()) return;
  const w = globalThis as unknown as { __trace?: TraceEntry[] };
  const log = (w.__trace ??= []);
  log.push(n ? { name, at: Date.now(), n } : { name, at: Date.now() });
  if (log.length > KEEP) log.splice(0, log.length - KEEP);
}

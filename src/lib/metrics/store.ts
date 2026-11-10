import { clear, createStore, del, entries, keys, set, type UseStore } from "idb-keyval";
import { sanitizeEvent, type MetricEvent } from "./events";

/** Its own database: the profile database's stores are fixed at its version. */
let store: UseStore | null = null;
function open(): UseStore {
  return (store ??= createStore("onbeat-metrics", "events"));
}

/** Kept this long, however often it is read. */
export const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
let seq = 0;
let pruned = false;

const pad = (n: number, width: number) => String(Math.max(0, Math.trunc(n))).padStart(width, "0");
/** Sorts by time, then by order written. */
const keyFor = (at: number) => `${pad(at, 15)}-${pad(seq++ % 1_000_000, 6)}-${Math.random().toString(36).slice(2, 6)}`;

/** Storage can be blocked or missing: the log is a nicety and never gets in the way. */
export async function addEvent(event: MetricEvent): Promise<void> {
  try {
    const clean = sanitizeEvent(event);
    if (!clean) return;
    await set(keyFor(clean.at), clean, open());
    if (!pruned) {
      pruned = true;
      await prune(Date.now());
    }
  } catch {}
}

async function prune(now: number): Promise<void> {
  const cutoff = pad(now - KEEP_MS, 15);
  const old = (await keys<string>(open())).filter((k) => k < cutoff);
  await Promise.all(old.map((k) => del(k, open())));
}

/** Events in the order they happened. */
export async function readEvents(): Promise<MetricEvent[]> {
  try {
    const rows = await entries<string, unknown>(open());
    return rows
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([, v]) => sanitizeEvent(v))
      .filter((e): e is MetricEvent => e !== null);
  } catch {
    return [];
  }
}

/**
 * Ends a study's hold on the log: events tagged with its code either lose the tag or, with `deleteThem`,
 * are deleted. Events from outside the study are left as they are. Rejects when storage cannot be read or changed.
 */
export async function releaseStudyEvents(code: string, deleteThem: boolean): Promise<void> {
  // No try: when storage fails this rejects, so a study's data that could not be deleted never looks deleted.
  const rows = await entries<string, unknown>(open());
  await Promise.all(
    rows.map(async ([key, value]) => {
      const event = sanitizeEvent(value);
      if (!event || event.study !== code) return;
      if (deleteThem) await del(key, open());
      else {
        const untagged: Partial<MetricEvent> = { ...event };
        delete untagged.study;
        await set(key, untagged, open());
      }
    }),
  );
}

export async function clearEvents(): Promise<void> {
  try {
    await clear(open());
  } catch {}
}

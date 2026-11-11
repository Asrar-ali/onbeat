import { idbKeyValue, type KeyValue } from "@/lib/profiles/kv";

/**
 * Small content-free marks beside the ledger: the person pressed Stop, or said no to something OnBeat
 * asked to do. They hold a time and a kind, never words. They feed the session summary.
 */
export interface LedgerEvent {
  at: number;
  event: "stopped" | "declined";
}

/** Checked by hand (no schema library: this runs in the first page's code). Keeps only the known keys. */
function parseEvent(e: unknown): LedgerEvent | null {
  if (typeof e !== "object" || e === null) return null;
  const { at, event } = e as Record<string, unknown>;
  if (typeof at !== "number" || !Number.isSafeInteger(at) || at < 0) return null;
  if (event !== "stopped" && event !== "declined") return null;
  return { at, event };
}

export const ledgerEventsKey = (profileId: string) => `ledger-events:${profileId}`;

let browserKv: KeyValue | null = null;
const defaultKv = () => (browserKv ??= idbKeyValue());

const queues = new Map<string, Promise<unknown>>();

export function appendLedgerEvent(profileId: string, e: LedgerEvent, kv: KeyValue = defaultKv()): Promise<void> {
  const parsed = parseEvent(e);
  if (!parsed) return Promise.reject(new Error("Not a ledger event"));
  const key = ledgerEventsKey(profileId);
  const run = (queues.get(key) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      const current = await readLedgerEvents(profileId, kv);
      await kv.set(key, [...current, parsed]);
    });
  queues.set(key, run);
  return run;
}

/** The marks, oldest first. Anything stored that isn't a mark is skipped. */
export async function readLedgerEvents(profileId: string, kv: KeyValue = defaultKv()): Promise<LedgerEvent[]> {
  const stored = await kv.get<unknown>(ledgerEventsKey(profileId));
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((e) => {
    const parsed = parseEvent(e);
    return parsed ? [parsed] : [];
  });
}

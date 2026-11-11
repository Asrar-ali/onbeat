import { z } from "zod";
import { idbKeyValue, type KeyValue } from "@/lib/profiles/kv";

/**
 * Small content-free marks beside the ledger: the person pressed Stop, or said no to something OnBeat
 * asked to do. They hold a time and a kind, never words. They feed the session summary.
 */
export interface LedgerEvent {
  at: number;
  event: "stopped" | "declined";
}

const EventSchema = z.object({
  at: z.number().int().nonnegative(),
  event: z.enum(["stopped", "declined"]),
}) satisfies z.ZodType<LedgerEvent>;

export const ledgerEventsKey = (profileId: string) => `ledger-events:${profileId}`;

let browserKv: KeyValue | null = null;
const defaultKv = () => (browserKv ??= idbKeyValue());

const queues = new Map<string, Promise<unknown>>();

export function appendLedgerEvent(profileId: string, e: LedgerEvent, kv: KeyValue = defaultKv()): Promise<void> {
  const parsed = EventSchema.safeParse(e);
  if (!parsed.success) return Promise.reject(new Error("Not a ledger event"));
  const key = ledgerEventsKey(profileId);
  const run = (queues.get(key) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      const current = await readLedgerEvents(profileId, kv);
      await kv.set(key, [...current, parsed.data]);
    });
  queues.set(key, run);
  return run;
}

/** The marks, oldest first. Anything stored that isn't a mark is skipped. */
export async function readLedgerEvents(profileId: string, kv: KeyValue = defaultKv()): Promise<LedgerEvent[]> {
  const stored = await kv.get<unknown>(ledgerEventsKey(profileId));
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((e) => {
    const parsed = EventSchema.safeParse(e);
    return parsed.success ? [parsed.data] : [];
  });
}

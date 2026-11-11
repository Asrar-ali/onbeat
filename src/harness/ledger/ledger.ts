import { idbKeyValue, type KeyValue } from "@/lib/profiles/kv";

/**
 * The authorship ledger: a local, append-only record of each line the person spoke and each action
 * they approved, with how they chose it and whether the AI drafted it. It holds a hash of the words,
 * and the words themselves only when the person turns on "keep my words". It never leaves the
 * device unless the person exports it.
 */
export interface LedgerEntry {
  at: number;
  kind: "spoken" | "action";
  how: "typed" | "picked" | "keywords" | "script" | "agent-approved" | "quick";
  aiDrafted: boolean;
  tool?: string;
  textHash: string;
  text?: string;
  /** Milliseconds from the partner's last line to this line being said, when it answered one. A time, not words. */
  replyMs?: number;
}

const HOW = ["typed", "picked", "keywords", "script", "agent-approved", "quick"];
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const optional = (v: unknown, ok: (v: unknown) => boolean) => v === undefined || ok(v);

/** Checks one stored or new entry by hand (no schema library: this runs in the first page's code). Keeps only the known keys. */
function parseEntry(e: unknown): LedgerEntry | null {
  if (typeof e !== "object" || e === null) return null;
  const r = e as Record<string, unknown>;
  if (!isCount(r.at) || (r.kind !== "spoken" && r.kind !== "action") || typeof r.how !== "string" || !HOW.includes(r.how) || typeof r.aiDrafted !== "boolean") return null;
  if (!optional(r.tool, (v) => typeof v === "string" && v.length <= 60)) return null;
  if (typeof r.textHash !== "string" || !/^[0-9a-f]{64}$/.test(r.textHash)) return null;
  if (!optional(r.text, (v) => typeof v === "string" && v.length <= 5000)) return null;
  if (!optional(r.replyMs, isCount)) return null;
  const entry: LedgerEntry = { at: r.at, kind: r.kind, how: r.how as LedgerEntry["how"], aiDrafted: r.aiDrafted, textHash: r.textHash };
  if (r.tool !== undefined) entry.tool = r.tool as string;
  if (r.text !== undefined) entry.text = r.text as string;
  if (r.replyMs !== undefined) entry.replyMs = r.replyMs as number;
  return entry;
}

export const ledgerKey = (profileId: string) => `ledger:${profileId}`;
export const keepWordsKey = (profileId: string) => `ledger-keep-words:${profileId}`;

let browserKv: KeyValue | null = null;
/** The profile database, opened on first use so importing this file never touches storage. */
const defaultKv = () => (browserKv ??= idbKeyValue());

/** SHA-256 of the words, as hex. */
export async function hashText(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function keepMyWords(profileId: string, kv: KeyValue = defaultKv()): Promise<boolean> {
  return (await kv.get<unknown>(keepWordsKey(profileId))) === true;
}

export async function setKeepMyWords(profileId: string, on: boolean, kv: KeyValue = defaultKv()): Promise<void> {
  await kv.set(keepWordsKey(profileId), on);
}

/** Appends run one after another per profile, so none is lost to a race. */
const queues = new Map<string, Promise<unknown>>();

export function appendLedger(profileId: string, e: LedgerEntry, kv: KeyValue = defaultKv()): Promise<void> {
  const parsed = parseEntry(e);
  if (!parsed) return Promise.reject(new Error("Not a ledger entry"));
  const key = ledgerKey(profileId);
  const run = (queues.get(key) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      const { text, ...rest } = parsed;
      const entry: LedgerEntry = text !== undefined && (await keepMyWords(profileId, kv)) ? { ...rest, text } : rest;
      const current = await readLedger(profileId, kv);
      await kv.set(key, [...current, entry]);
    });
  queues.set(key, run);
  return run;
}

/** The entries, oldest first. Anything stored that isn't an entry is skipped. */
export async function readLedger(profileId: string, kv: KeyValue = defaultKv()): Promise<LedgerEntry[]> {
  const stored = await kv.get<unknown>(ledgerKey(profileId));
  if (!Array.isArray(stored)) return [];
  return stored.flatMap((e) => {
    const parsed = parseEntry(e);
    return parsed ? [parsed] : [];
  });
}

/** The whole ledger as JSON, for the person to keep or hand over. */
export async function exportLedger(profileId: string, kv: KeyValue = defaultKv()): Promise<string> {
  return JSON.stringify({ v: 1, profileId, exportedAt: Date.now(), entries: await readLedger(profileId, kv) }, null, 2);
}

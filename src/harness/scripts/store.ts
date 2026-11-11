import { idbKeyValue, type KeyValue } from "@/lib/profiles/kv";
import { scriptsKey } from "./keys";
import { SCRIPT_LIMITS } from "./limits";

export { scriptsKey };

/**
 * A script is the person's own words, prepared on a good day to be said one step at a time on a bad
 * one (what to tell the physio about an arm, how to ask for time). It lives on the device, in the
 * profile's own store, so it runs with no network.
 */
export interface Script {
  id: string;
  title: string;
  steps: string[];
  /** The skill pack it was made for (e.g. "physio"), when there is one. */
  pack?: string;
  /** True when the helper wrote any of it. Kept so the ledger tells the truth about who wrote what is said. */
  aiDrafted?: boolean;
  updatedAt: number;
}

export { SCRIPT_LIMITS };

const text = (v: unknown, max: number, trim = false): string | null => {
  if (typeof v !== "string") return null;
  const t = trim ? v.trim() : v;
  return t.length >= 1 && t.length <= max ? t : null;
};

/** Checks one script by hand (no schema library: scripts are in the first page, because they run with no network). Keeps only the known keys; null when it is not a script. */
function parseScript(v: unknown): Script | null {
  if (typeof v !== "object" || v === null) return null;
  const r = v as Record<string, unknown>;
  const id = text(r.id, 80);
  const title = text(r.title, SCRIPT_LIMITS.title, true);
  if (id === null || title === null || !Array.isArray(r.steps) || r.steps.length < 1 || r.steps.length > SCRIPT_LIMITS.steps) return null;
  const steps = r.steps.map((x) => text(x, SCRIPT_LIMITS.step, true));
  if (steps.some((x) => x === null)) return null;
  if (typeof r.updatedAt !== "number" || !Number.isSafeInteger(r.updatedAt) || r.updatedAt < 0) return null;
  const script: Script = { id, title, steps: steps as string[], updatedAt: r.updatedAt };
  if (r.pack !== undefined) {
    const pack = text(r.pack, 60);
    if (pack === null) return null;
    script.pack = pack;
  }
  if (r.aiDrafted !== undefined) {
    if (typeof r.aiDrafted !== "boolean") return null;
    script.aiDrafted = r.aiDrafted;
  }
  return script;
}

export interface ScriptInput {
  /** Set to edit a script; left out to make a new one. */
  id?: string;
  title: string;
  steps: string[];
  pack?: string;
  aiDrafted?: boolean;
}

let browserKv: KeyValue | null = null;
/** The profile database, opened on first use so importing this file never touches storage. */
const defaultKv = () => (browserKv ??= idbKeyValue());

/** All of a profile's scripts, the one changed last first. Anything stored that isn't a script is skipped. */
export async function listScripts(profileId: string, kv: KeyValue = defaultKv()): Promise<Script[]> {
  const stored = await kv.get<unknown>(scriptsKey(profileId));
  if (!Array.isArray(stored)) return [];
  const scripts = stored.flatMap((s) => {
    const parsed = parseScript(s);
    return parsed ? [parsed] : [];
  });
  return scripts.toSorted((a, b) => b.updatedAt - a.updatedAt);
}

export async function getScript(profileId: string, id: string, kv: KeyValue = defaultKv()): Promise<Script | undefined> {
  return (await listScripts(profileId, kv)).find((s) => s.id === id);
}

/** Changes run one after another per profile, so none is lost to a race. */
const queues = new Map<string, Promise<unknown>>();
function exclusive<T>(profileId: string, job: () => Promise<T>): Promise<T> {
  const key = scriptsKey(profileId);
  const run = (queues.get(key) ?? Promise.resolve()).catch(() => {}).then(job);
  queues.set(key, run);
  return run;
}

/**
 * Makes or edits a script. Words are trimmed and empty steps dropped. Throws when what is left is not a
 * script (no title, no steps, too long, too many), and nothing is saved then.
 */
export function saveScript(profileId: string, input: ScriptInput, kv: KeyValue = defaultKv(), now = Date.now()): Promise<Script> {
  return exclusive(profileId, async () => {
    const current = await listScripts(profileId, kv);
    const before = input.id ? current.find((s) => s.id === input.id) : undefined;
    const aiDrafted = input.aiDrafted ?? before?.aiDrafted;
    const pack = input.pack ?? before?.pack;
    const script = parseScript({
      id: before?.id ?? input.id ?? `s_${crypto.randomUUID()}`,
      title: input.title,
      steps: input.steps.map((s) => s.trim()).filter(Boolean),
      ...(pack ? { pack } : {}),
      ...(aiDrafted ? { aiDrafted } : {}),
      updatedAt: now,
    });
    if (!script) throw new Error("That is not a script: it needs a title and one to a few short steps.");
    if (!before && current.length >= SCRIPT_LIMITS.scripts) throw new Error("There are too many scripts. Delete one first.");
    await kv.set(scriptsKey(profileId), [script, ...current.filter((s) => s.id !== script.id)]);
    return script;
  });
}

export function deleteScript(profileId: string, id: string, kv: KeyValue = defaultKv()): Promise<void> {
  return exclusive(profileId, async () => {
    const current = await listScripts(profileId, kv);
    await kv.set(scriptsKey(profileId), current.filter((s) => s.id !== id));
  });
}

/** The steps (or any list) with one moved a place up (-1) or down (1). At the ends nothing moves. */
export function moveStep<T>(steps: readonly T[], index: number, by: -1 | 1): T[] {
  const to = index + by;
  if (to < 0 || to >= steps.length || index < 0 || index >= steps.length) return [...steps];
  const next = [...steps];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

import { z } from "zod";
import { idbKeyValue, type KeyValue } from "@/lib/profiles/kv";
import { scriptsKey } from "./keys";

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

export const SCRIPT_LIMITS = { title: 80, step: 300, steps: 30, scripts: 50 } as const;

const ScriptSchema = z.object({
  id: z.string().min(1).max(80),
  title: z.string().trim().min(1).max(SCRIPT_LIMITS.title),
  steps: z.array(z.string().trim().min(1).max(SCRIPT_LIMITS.step)).min(1).max(SCRIPT_LIMITS.steps),
  pack: z.string().min(1).max(60).optional(),
  aiDrafted: z.boolean().optional(),
  updatedAt: z.number().int().nonnegative(),
}) satisfies z.ZodType<Script>;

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
    const parsed = ScriptSchema.safeParse(s);
    return parsed.success ? [parsed.data] : [];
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
    const script = ScriptSchema.parse({
      id: before?.id ?? input.id ?? `s_${crypto.randomUUID()}`,
      title: input.title,
      steps: input.steps.map((s) => s.trim()).filter(Boolean),
      ...(pack ? { pack } : {}),
      ...(aiDrafted ? { aiDrafted } : {}),
      updatedAt: now,
    });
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

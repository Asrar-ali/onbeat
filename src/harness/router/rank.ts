import type { ProviderCooldown } from "@/lib/server/providers";
import type { ModelEntry, Privacy, RouteHints, RouterTask } from "./types";

const PRIVACY_RANK: Record<Privacy, number> = { device: 0, "local-network": 1, cloud: 2 };

/** Jobs where a person waits on the screen for words: the quickest model wins. */
const QUICK_TASKS: ReadonlySet<RouterTask> = new Set<RouterTask>(["reply.fast", "keywords.expand", "notes.extract"]);

/** Jobs that need the strongest model whatever the cost. */
const STRONG_TASKS: ReadonlySet<RouterTask> = new Set<RouterTask>(["agent.plan", "agent.check", "vision.read", "summarize"]);

type Key = number[];

/** Lower sorts first. */
function sortKey(task: RouterTask, hints: RouteHints, e: ModelEntry): Key {
  const privacy = PRIVACY_RANK[e.privacy];
  // A health message gets the best answer, even from a slower model.
  if (hints.health && task === "reply.careful") return [-e.quality, privacy, e.cost, e.firstTokenMs];
  // A tired person gets the quickest answer; the model that stays closest to them breaks a tie.
  if (hints.lowEnergy || QUICK_TASKS.has(task)) return [privacy, e.firstTokenMs, -e.quality, e.cost];
  if (STRONG_TASKS.has(task)) return [-e.quality, privacy, e.cost, e.firstTokenMs];
  // reply.careful: stay close to the person first, then take the stronger model.
  return [privacy, -e.quality, e.firstTokenMs, e.cost];
}

function compare(a: Key, b: Key): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/**
 * The configured models that can do `task`, best first. Private mode keeps only the ones that stay on
 * this machine or network (so it can return nothing). A model whose provider is cooling down goes
 * last instead of being dropped, so it is still tried when nothing else answers.
 */
export function rank(task: RouterTask, hints: RouteHints, entries: ModelEntry[], cooldown: ProviderCooldown): ModelEntry[] {
  const keyed = entries
    .filter((e) => e.tasks.includes(task))
    .filter((e) => !hints.privateMode || e.privacy !== "cloud")
    .filter((e) => !hints.needTools || e.tools)
    .filter((e) => !hints.needVision || e.vision)
    .map((e, index) => ({ e, index, key: sortKey(task, hints, e), cooling: cooldown.isCooling(e.provider) }));
  keyed.sort((a, b) => Number(a.cooling) - Number(b.cooling) || compare(a.key, b.key) || a.index - b.index);
  return keyed.map((k) => k.e);
}

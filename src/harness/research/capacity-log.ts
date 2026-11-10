import type { CapacityMode } from "@/harness/ability/types";
import { metricsActive } from "@/lib/metrics/log";
import { getStudy } from "./study";

export interface CapacityChange {
  at: number;
  mode: CapacityMode;
}

const KEY = "onbeat:study-capacity";
const MODES: readonly CapacityMode[] = ["full", "simple", "minimal"];
/** Changes are rare; this keeps the list small however long the study runs. */
const MAX = 1000;

export function readCapacityChanges(): CapacityChange[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(stored)) return [];
    return stored.flatMap((e) => {
      const mode = MODES.find((m) => m === e?.mode);
      return mode && typeof e.at === "number" && Number.isFinite(e.at) ? [{ at: e.at as number, mode }] : [];
    });
  } catch {
    return [];
  }
}

export function clearCapacityChanges(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

/**
 * Notes the capacity mode the screen is in, when it is not the mode last noted. Only while in a study,
 * with timing stats on and the conversation on the record. A time and a mode, nothing else.
 */
export function recordCapacityMode(mode: CapacityMode, at: number = Date.now()): void {
  if (!getStudy() || !metricsActive()) return;
  const all = readCapacityChanges();
  if (all.at(-1)?.mode === mode) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([...all, { at, mode }].slice(-MAX)));
  } catch {}
}

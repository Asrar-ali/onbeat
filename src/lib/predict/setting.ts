import { useSyncExternalStore } from "react";

const KEY = "onbeat:predict";
const listeners = new Set<() => void>();
let current: boolean | null = null;

/** Word suggestions while typing. On unless the person turned them off. */
export function getPredictOn(): boolean {
  if (current === null) {
    try {
      current = localStorage.getItem(KEY) !== "off";
    } catch {
      current = true;
    }
  }
  return current;
}

export function setPredictOn(on: boolean): void {
  current = on;
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // Blocked: the choice holds for this page.
  }
  listeners.forEach((l) => l());
}

/** Only for tests: forget what was read. */
export function resetPredictSetting(): void {
  current = null;
  listeners.forEach((l) => l());
}

export function usePredictOn(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getPredictOn,
    () => true,
  );
}

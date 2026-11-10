"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { CapacityMode } from "@/harness/ability/types";
import { recordCapacityMode } from "./capacity-log";
import { getStudy, subscribeStudy } from "./study";

/**
 * Notes each change of capacity mode while the person is in a study. Joining notes the mode they are
 * in then, so the file starts from a known point.
 */
export function useStudyCapacityLog(mode: CapacityMode, ready: boolean): void {
  const study = useSyncExternalStore(subscribeStudy, getStudy, () => null);
  useEffect(() => {
    if (ready && study) recordCapacityMode(mode);
  }, [mode, ready, study]);
}

"use client";

import { useSyncExternalStore } from "react";
import { getServerSettings, getSettings, subscribeSettings, type Settings } from "@/lib/settings";

/** The scan speed, scan mode and dwell time, and the rest of the settings with them. */
export function useInputSettings(): Settings {
  return useSyncExternalStore(subscribeSettings, getSettings, getServerSettings);
}

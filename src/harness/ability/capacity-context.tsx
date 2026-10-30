"use client";

import { createContext, useContext, type ReactNode } from "react";
import { adaptation, capacityMode } from "./capacity";
import { DEFAULT_ABILITY } from "./profile";
import type { AbilityProfile, Adaptation, CapacityMode } from "./types";

interface Capacity {
  profile: AbilityProfile;
  mode: CapacityMode;
  adaptation: Adaptation;
}

const FULL: Capacity = {
  profile: DEFAULT_ABILITY,
  mode: capacityMode({ profile: DEFAULT_ABILITY }),
  adaptation: adaptation("full", DEFAULT_ABILITY),
};

const CapacityContext = createContext<Capacity>(FULL);

/** Makes the open profile's capacity available to everything under it. */
export function CapacityProvider({ value, children }: { value: Capacity; children: ReactNode }) {
  return <CapacityContext.Provider value={value}>{children}</CapacityContext.Provider>;
}

/** What the person can do today, and how the screen adapts to it. Full capacity outside a provider. */
export function useCapacity(): Capacity {
  return useContext(CapacityContext);
}

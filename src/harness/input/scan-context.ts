"use client";

import { createContext, useContext } from "react";
import type { AnyGroup } from "./scan";

/** A control the scanner, dwell and the "Did you mean?" question know about. */
export interface ScanEntry {
  el: HTMLElement;
  group: AnyGroup;
  /** Within the group, smaller comes first. */
  order: number;
  /** What it is called out loud. Falls back to its accessible name or text. */
  label?: string;
  /** "stop": ends something running; always reachable first (see buildLayout). */
  priority?: "stop";
  /** A named part of the group (a word category), scanned as a group of its own. */
  part?: string;
}

export interface ScanApi {
  /** Adds or replaces the entry for this element. Returns what removes it. */
  register: (entry: ScanEntry) => () => void;
  /** Whether something else already stands for this element. */
  has: (el: HTMLElement) => boolean;
  /** Something is scanning, dwelling or asking: otherwise regions only need to size their controls. */
  active: boolean;
  /** The smallest tap target, in px, that this person's controls should have. */
  targetPx: number;
}

/** Outside a provider nothing is scanned, dwelt on or asked about: controls are plain controls. */
export const NO_SCAN: ScanApi = {
  register: () => () => {},
  has: () => false,
  active: false,
  targetPx: 44,
};

export const ScanContext = createContext<ScanApi>(NO_SCAN);

export const useScanApi = (): ScanApi => useContext(ScanContext);

/** The group the scan highlight is in (at group or choice level), or null. Kept apart from ScanApi so a moving highlight does not re-register every control. */
export const ScanHoldContext = createContext<AnyGroup | null>(null);

/** True while the scan highlight is inside `group`: a list that changes under a switch user's highlight should wait. */
export const useScanHolding = (group: AnyGroup): boolean => useContext(ScanHoldContext) === group;

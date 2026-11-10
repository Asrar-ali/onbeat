"use client";

import { useEffect, type RefObject } from "react";

/** How long after the reply list or tray changes shape a tap is taken at face value instead of asked about. */
export const SETTLE_MS = 700;

let lastShift = -Infinity;

/** Something just moved: replies arrived, the tray grew or shrank. */
export function noteLayoutShift(now = Date.now()) {
  lastShift = now;
}

/**
 * Whether the screen moved a moment ago. A tap right after that lands on whatever slid under the finger, so
 * "Did you mean?" would only ask about a neighbour the person never aimed at.
 */
export function layoutIsSettling(now = Date.now()): boolean {
  return now - lastShift < SETTLE_MS;
}

export function forgetLayoutShifts() {
  lastShift = -Infinity;
}

/** Marks every change to the shape of `ref`'s element, or of what is inside it, as a layout shift. */
export function useWatchLayoutShift(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => noteLayoutShift());
    resize?.observe(el);
    const mutate = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => noteLayoutShift());
    mutate?.observe(el, { childList: true, subtree: true });
    return () => {
      resize?.disconnect();
      mutate?.disconnect();
    };
  }, [ref]);
}

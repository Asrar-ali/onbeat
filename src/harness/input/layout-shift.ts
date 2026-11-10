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

/** Where every button inside `el` is, as one string: it changes exactly when a button moved or changed size. */
function signature(el: Element): string {
  return Array.from(el.querySelectorAll("button, a, input, select"), (c) => {
    const r = c.getBoundingClientRect();
    return `${Math.round(r.top)}:${Math.round(r.left)}:${Math.round(r.height)}:${Math.round(r.width)}`;
  }).join("|");
}

/**
 * Marks a layout shift whenever a control inside `ref`'s element moves or changes size (replies arriving, the tray
 * growing). Changes that move nothing, such as a status line's words changing, are not shifts.
 */
export function useWatchLayoutShift(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let seen = signature(el);
    let frame = 0;
    // Measured once a frame, however many changes came in, so reading positions never slows a burst of updates.
    const check = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const now = signature(el);
        if (now !== seen) {
          seen = now;
          noteLayoutShift();
        }
      });
    };
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    resize?.observe(el);
    const mutate = typeof MutationObserver === "undefined" ? null : new MutationObserver(check);
    mutate?.observe(el, { childList: true, subtree: true });
    return () => {
      resize?.disconnect();
      mutate?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ref]);
}

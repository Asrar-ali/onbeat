"use client";

import { useEffect } from "react";

interface Args {
  enabled: boolean;
  /** How long to hold still, in ms. */
  dwellMs: number;
  /** The control this element (or something inside it) belongs to, if it can be pressed. */
  controlAt: (target: Element) => HTMLElement | null;
  /**
   * Returns "again" to ask for a second dwell on the same control, without leaving it, or "leave" to ask for
   * a second dwell only after the pointer has left the control and come back (for what cannot be undone).
   */
  press: (el: HTMLElement) => void | "again" | "leave";
}

/**
 * Hold the pointer still on a control (mouse, head or eye tracker) and it is pressed after `dwellMs`.
 * Moving off first cancels it. A control is pressed once per visit: it must be left before it can be
 * pressed again. While waiting, the control shows a filling bar (`data-dwell`, see globals.css).
 */
export function useDwell({ enabled, dwellMs, controlAt, press }: Args) {
  useEffect(() => {
    if (!enabled) return;
    let waiting: { el: HTMLElement; timer: ReturnType<typeof setTimeout> } | null = null;
    /** Pressed already on this visit. */
    let done: HTMLElement | null = null;

    const stopWaiting = () => {
      if (!waiting) return;
      clearTimeout(waiting.timer);
      waiting.el.removeAttribute("data-dwell");
      waiting.el.style.removeProperty("--dwell-ms");
      waiting = null;
    };

    const begin = (el: HTMLElement) => {
      stopWaiting();
      el.setAttribute("data-dwell", "waiting");
      el.style.setProperty("--dwell-ms", `${dwellMs}ms`);
      waiting = {
        el,
        timer: setTimeout(() => {
          stopWaiting();
          done = el;
          if (press(el) === "again") {
            // Asked to confirm: the pointer is still on it, so the wait starts again.
            done = null;
            begin(el);
          }
        }, dwellMs),
      };
    };

    const over = (e: Event) => {
      const el = e.target instanceof Element ? controlAt(e.target) : null;
      if (!el || el === waiting?.el || el === done) return;
      begin(el);
    };

    const out = (e: Event) => {
      const to = (e as PointerEvent).relatedTarget;
      const stillInside = (el: HTMLElement | null) => !!el && to instanceof Node && el.contains(to);
      if (waiting && !stillInside(waiting.el)) stopWaiting();
      if (done && !stillInside(done)) done = null;
    };

    // A real tap or click is its own choice: it takes the place of the wait.
    const clicked = (e: MouseEvent) => {
      if (e.detail > 0) stopWaiting();
    };

    document.addEventListener("pointerover", over);
    document.addEventListener("pointerout", out);
    document.addEventListener("click", clicked, true);
    return () => {
      document.removeEventListener("pointerover", over);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("click", clicked, true);
      stopWaiting();
    };
  }, [enabled, dwellMs, controlAt, press]);
}

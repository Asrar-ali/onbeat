"use client";

import { useLayoutEffect, type ReactNode } from "react";
import { useScanRegion } from "@/harness/input/selectable";

/**
 * The bar along the top of every screen: the mark, then `stop`, then `start`, with `end` pushed to the right.
 * `stop` is Stop, which comes right after the mark so it is always in the same place. `below` is a second row.
 */
export function TopBar({ start, end, below, stop }: { start?: ReactNode; end?: ReactNode; below?: ReactNode; stop?: ReactNode }) {
  // Everything that is put in the bar can be scanned, dwelt on and made bigger without each part knowing.
  const region = useScanRegion<HTMLElement>("top");
  // What sits beside the bar (the Emergency rail) starts below it, wherever the bar wraps to: its height is a CSS variable.
  useLayoutEffect(() => {
    const el = region.current;
    if (!el) return;
    const root = document.documentElement;
    const set = () => root.style.setProperty("--header-h", `${el.offsetHeight}px`);
    set();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(set);
    watch.observe(el);
    return () => {
      watch.disconnect();
      root.style.removeProperty("--header-h");
    };
  }, [region]);
  return (
    <header ref={region} className="border-b border-edge bg-surface pt-[env(safe-area-inset-top)]">
      <div className="group/row mx-auto flex w-full max-w-[90rem] flex-wrap items-center gap-2 px-4 py-3 sm:gap-3 lg:px-8 max-sm:[html[data-tight]_&]:py-2 [html[data-large-text]_&]:gap-1 [html[data-large-text]_&]:px-2">
        <p className="flex shrink-0 items-center gap-2 [html[data-large-text]_&]:hidden text-section font-bold tracking-tight sm:mr-2 sm:text-title" translate="no">
          {/* While Stop shows on a phone (or Emergency is labelled at 320 px) the whole mark steps aside, dot and word, so no lone dot is left looking like a badge. */}
          <span aria-hidden="true" className="size-3 rounded-full bg-cue shadow-[0_0_0_3px_color-mix(in_srgb,var(--cue)_25%,transparent)] max-sm:group-has-[[data-scan-priority=stop]]/row:hidden max-[24rem]:group-has-[[data-emergency-word]]/row:hidden" />
          <span className="max-sm:group-has-[[data-scan-priority=stop]]/row:sr-only max-[24rem]:group-has-[[data-emergency-word]]/row:sr-only [html[data-large-text]_&]:sr-only">OnBeat</span>
        </p>
        {stop}
        {start}
        {/* Wraps too, so double-size text at 320 px doesn't push the page sideways. */}
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">{end}</div>
      </div>
      {below}
    </header>
  );
}

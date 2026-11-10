"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useWatchLayoutShift } from "@/harness/input/layout-shift";

/**
 * The card at the bottom of the conversation: replies, then the type row. Docked to the bottom edge below 1024 px;
 * from 1024 px it is the right-hand column beside the thread (40% of the width, at most 520 px).
 * Below 1024 px it takes what it needs up to 72% of the height (and never less than half of it, or 17rem) and scrolls inside itself, with the type row kept at its bottom edge (see `TrayComposer`);
 * the thread above gives way first, so at least the first reply and Speak are always on screen (UX2-F1).
 * Whatever gets focus inside is scrolled clear of the type row (`--composer-h`, measured below, is the scroll padding): WCAG 2.4.11.
 */
export function Tray({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // Replies arriving or the tray changing shape move the buttons: a tap just after is not second-guessed (see "Did you mean?").
  useWatchLayoutShift(box);
  // The type row sits over the bottom of the scrolled content; a focused reply or phrase must stop above it, not under it.
  useEffect(() => {
    const tray = box.current;
    const composer = tray?.querySelector<HTMLElement>("[data-tray-composer]");
    if (!tray || !composer || typeof ResizeObserver === "undefined") return;
    const measure = () => tray.style.setProperty("--composer-h", `${composer.offsetHeight}px`);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(composer);
    return () => watch.disconnect();
  }, []);
  return (
    <div
      ref={box}
      className="tray flex shrink-0 flex-col lg:max-h-full lg:w-2/5 lg:max-w-[32.5rem] lg:self-start lg:overflow-y-auto gap-3 max-sm:[@media(height<700px)]:gap-2 rounded-card border border-edge bg-surface p-3 shadow-tray sm:p-4 max-lg:-mx-4 max-lg:rounded-t-sheet max-lg:rounded-b-none max-lg:border-x-0 max-lg:border-b-0 max-lg:pb-[calc(env(safe-area-inset-bottom)+0.75rem)] max-lg:max-h-[72dvh] max-lg:min-h-[min(17rem,50dvh)] max-lg:[html[data-tight]_&]:min-h-[min(15rem,45dvh)] max-lg:[html[data-large-text]_&]:min-h-0 max-lg:shrink max-lg:overflow-y-auto max-lg:scroll-pb-[calc(var(--composer-h,6rem)+0.75rem)] short:max-h-[72dvh] short:min-h-[min(17rem,50dvh)] short:shrink short:overflow-y-auto lg:scroll-pb-[calc(var(--composer-h,0px)+0.75rem)]"
    >
      {children}
    </div>
  );
}

/** The type row, kept at the bottom edge of a tray that scrolls, so Speak is never below the fold (UX-18). */
export function TrayComposer({ children }: { children: ReactNode }) {
  return <div data-tray-composer className="sticky bottom-0 z-10 -mx-3 flex flex-col gap-3 max-sm:[@media(height<700px)]:gap-2 bg-surface px-3 pb-1 sm:-mx-4 sm:px-4 lg:static lg:mx-0 lg:p-0">{children}</div>;
}

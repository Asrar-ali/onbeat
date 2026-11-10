"use client";

import { useRef, type ReactNode } from "react";
import { useWatchLayoutShift } from "@/harness/input/layout-shift";

/**
 * The card at the bottom of the conversation: replies, then the type row. Docked to the bottom edge below 1024 px;
 * from 1024 px it is the right-hand column beside the thread (40% of the width, at most 520 px).
 * Below 1024 px it takes at most 66% of the height and scrolls inside itself, with the type row kept at its bottom edge (see `TrayComposer`).
 * On short windows (see `short` in globals.css) it takes at most 60% of the height, gives way to the thread, and scrolls inside itself, so the thread above stays readable.
 */
export function Tray({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // Replies arriving or the tray changing shape move the buttons: a tap just after is not second-guessed (see "Did you mean?").
  useWatchLayoutShift(box);
  return (
    <div ref={box} className="tray flex shrink-0 flex-col lg:max-h-full lg:w-2/5 lg:max-w-[32.5rem] lg:self-start lg:overflow-y-auto gap-3 max-sm:[@media(height<700px)]:gap-2 rounded-card border border-edge bg-surface p-3 shadow-tray sm:p-4 max-lg:-mx-4 max-lg:rounded-t-sheet max-lg:rounded-b-none max-lg:border-x-0 max-lg:border-b-0 max-lg:pb-[calc(env(safe-area-inset-bottom)+0.75rem)] max-lg:max-h-[66dvh] max-lg:min-h-0 max-lg:shrink max-lg:overflow-y-auto short:max-h-[60dvh] short:min-h-0 short:shrink short:overflow-y-auto">
      {children}
    </div>
  );
}

/** The type row, kept at the bottom edge of a tray that scrolls, so Speak is never below the fold (UX-18). */
export function TrayComposer({ children }: { children: ReactNode }) {
  return <div data-tray-composer className="sticky bottom-0 z-10 -mx-3 flex flex-col gap-3 max-sm:[@media(height<700px)]:gap-2 bg-surface px-3 pb-1 sm:-mx-4 sm:px-4 lg:static lg:mx-0 lg:p-0">{children}</div>;
}

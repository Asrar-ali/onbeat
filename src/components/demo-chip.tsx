import { useSyncExternalStore } from "react";
import { secondaryButton } from "./ui";

/** Whether `<html data-large-text>` is set now (see use-tight-screen.ts). */
export function useIsLargeText(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const watch = new MutationObserver(onChange);
      watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-large-text"] });
      return () => watch.disconnect();
    },
    () => document.documentElement.hasAttribute("data-large-text"),
    () => false,
  );
}

/** Shown in the top bar while a demo is open, so nobody mistakes the example person's notes for their own. The menu beside it names the demo. */
export function DemoChip({ onSetup }: { onSetup: () => void }) {
  return (
    <p className="flex items-center gap-3 text-label">
      <span className="rounded-full bg-cue px-3 py-1 font-bold text-on-cue">Demo</span>
      <span className="hidden 2xl:inline">Nothing you do here is saved.</span>
      {/* From 1440 px; below that the bar keeps to one row, and the menu offers "Set up your own profile". */}
      <button type="button" onClick={onSetup} className={`${secondaryButton} hidden min-[90rem]:inline-block`}>
        Set up your own
      </button>
    </p>
  );
}

/**
 * On a phone, where the bar has no room for the chip: one short line under it that says this is a demo of someone else and that nothing is saved.
 * One line, so it costs the tray little (it steps aside while you type, and on a screen under 34rem tall, and at larger text (not drawn at all there), where the first reply and Speak need every row); the way out is "Set up your own profile" in the menu.
 */
export function DemoStrip({ name }: { name: string }) {
  return (
    <p role="note" className="typing-hide [@media(height<34rem)]:hidden rounded-card border-2 border-ink bg-cue px-3 py-1.5 text-note font-bold text-on-cue [overflow-wrap:anywhere] [html[data-tight]_&]:py-0.5 [html[data-tight]_&]:text-label">
      Demo: {name}. Nothing is saved.
    </p>
  );
}

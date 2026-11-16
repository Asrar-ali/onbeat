"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { DismissButton } from "@/components/notice-banner";
import { clearSoundFailure, soundFailed, SOUND_FAILED_TEXT, SOUND_LOCKED_TEXT, subscribeSound } from "./sound-state";

/** The browser has not seen a key or a tap on this page yet: it will keep every sound silent until it does. */
const locked = (): boolean => typeof navigator !== "undefined" && navigator.userActivation !== undefined && navigator.userActivation.hasBeenActive === false;

/** A failure notice goes by itself after this long; the line itself keeps its "Not played" mark. */
const FAILED_HIDE_MS = 10_000;

function Notice({ text, onDismiss, autoHideMs }: { text: string; onDismiss: () => void; autoHideMs?: number }) {
  useEffect(() => {
    if (!autoHideMs) return;
    const timer = setTimeout(onDismiss, autoHideMs);
    return () => clearTimeout(timer);
  }, [autoHideMs, onDismiss, text]);
  return (
    <div role="status" className="flex items-center gap-3 rounded-card border-2 border-edge-strong bg-surface py-1 pr-2 pl-4 text-note shadow-lift">
      <p className="min-w-0 flex-1 py-2 [overflow-wrap:anywhere]">{text}</p>
      <DismissButton onDismiss={onDismiss} scan={{ group: "cards", order: -2 }} />
    </div>
  );
}

/**
 * Two things a dwell or switch user cannot work out alone: the browser keeps sound off until the first key or
 * tap, and a line the device could not speak must not look as if it was. Both can be dismissed by any way of choosing.
 */
export function SoundNotices({ dwell }: { dwell: boolean }) {
  const failed = useSyncExternalStore(subscribeSound, soundFailed, () => false);
  const [dismissedLock, setDismissedLock] = useState(false);
  // The first key or tap turns sound on: the notice goes without waiting for the browser to say so.
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    if (!dwell) return;
    const events = ["keydown", "pointerdown", "touchend"] as const;
    const done = () => setPressed(true);
    events.forEach((type) => window.addEventListener(type, done, true));
    return () => events.forEach((type) => window.removeEventListener(type, done, true));
  }, [dwell]);
  const needsTap = dwell && !pressed && locked();
  if (!needsTap && !failed) return null;
  return (
    <div data-scan-skip className="fixed inset-x-3 top-[calc(var(--header-h,4rem)+0.5rem)] z-50 mx-auto flex max-w-md flex-col gap-2">
      {needsTap && !dismissedLock && <Notice text={SOUND_LOCKED_TEXT} onDismiss={() => setDismissedLock(true)} />}
      {failed && <Notice text={SOUND_FAILED_TEXT} onDismiss={clearSoundFailure} autoHideMs={FAILED_HIDE_MS} />}
    </div>
  );
}

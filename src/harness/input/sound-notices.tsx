"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Selectable } from "./selectable";
import { clearSoundFailure, soundFailed, SOUND_FAILED_TEXT, SOUND_LOCKED_TEXT, subscribeSound } from "./sound-state";

/** The browser has not seen a key or a tap on this page yet: it will keep every sound silent until it does. */
const locked = (): boolean => typeof navigator !== "undefined" && navigator.userActivation !== undefined && navigator.userActivation.hasBeenActive === false;

const button = "min-h-14 shrink-0 rounded-control border-2 border-ink bg-raised px-5 text-body font-bold";

function Notice({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <div role="status" className="flex items-center gap-3 rounded-control border-2 border-ink bg-surface p-3 shadow-tray">
      <p className="min-w-0 flex-1 text-body font-bold break-words">{text}</p>
      <Selectable group="cards" order={-2} onSelect={onDismiss} className={button}>
        Dismiss
      </Selectable>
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
    <div data-scan-skip className="fixed inset-x-3 top-3 z-50 mx-auto flex max-w-md flex-col gap-2">
      {needsTap && !dismissedLock && <Notice text={SOUND_LOCKED_TEXT} onDismiss={() => setDismissedLock(true)} />}
      {failed && <Notice text={SOUND_FAILED_TEXT} onDismiss={clearSoundFailure} />}
    </div>
  );
}

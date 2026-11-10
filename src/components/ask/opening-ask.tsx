"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { screenCard, secondaryButton } from "../ui";

export const ASK_OFFLINE_TEXT = "You're offline. Ask OnBeat needs the internet. Your scripts, words and Emergency still work.";
/** After this long, a way back is offered: the screen may never come (a dropped network, a failed load). */
export const OPENING_PATIENCE_MS = 5000;

const subscribeOnline = (fn: () => void) => {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
};
const isOffline = () => navigator.onLine === false;

/**
 * Shown for the moment Ask OnBeat takes to load, so the screen is never blank and focus has
 * somewhere to be. Offline it says so at once instead (and follows the network as it comes and
 * goes); after 5 seconds it offers Back.
 */
export function OpeningAsk({ onBack }: { onBack?: () => void }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const { adaptation } = useCapacity();
  const offline = useSyncExternalStore(subscribeOnline, isOffline, () => false);
  const [slow, setSlow] = useState(false);
  useEffect(() => ref.current?.focus(), []);
  useEffect(() => {
    if (offline) return;
    const t = setTimeout(() => setSlow(true), OPENING_PATIENCE_MS);
    return () => clearTimeout(t);
  }, [offline]);
  return (
    <section className={`${screenCard} flex max-w-3xl flex-col gap-4`}>
      <p ref={ref} role="status" tabIndex={-1} className={offline ? "text-body font-bold" : "text-caption font-bold"}>
        {offline ? ASK_OFFLINE_TEXT : "Opening Ask OnBeat…"}
      </p>
      {slow && !offline && <p className="text-body">This is taking a while.</p>}
      {onBack && (offline || slow) && (
        <button type="button" onClick={onBack} className={`${secondaryButton} self-start`} style={{ minHeight: adaptation.targetPx, minWidth: adaptation.targetPx }}>
          Back
        </button>
      )}
    </section>
  );
}

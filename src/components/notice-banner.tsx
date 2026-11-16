"use client";

import { Info, X } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";

/** What the notice says after a profile was restored from an export. */
export const importedNotice = (name: string) => `Imported ${name}'s profile.`;

/**
 * A screen-wide notice under the top bar. Ones that can be dismissed have a close button; with `autoHideMs` they also
 * go by themselves, so a passing remark does not sit on the first screen with the other questions.
 */
export function Notice({ text, onDismiss, autoHideMs }: { text: string; onDismiss?: () => void; autoHideMs?: number }) {
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  });
  const dismissible = Boolean(onDismiss);
  useEffect(() => {
    if (!autoHideMs || !dismissible) return;
    const timer = setTimeout(() => dismiss.current?.(), autoHideMs);
    return () => clearTimeout(timer);
  }, [text, autoHideMs, dismissible]);
  return (
    <div className="flex items-center gap-3 rounded-card border-2 border-edge-strong bg-surface py-1 pr-2 pl-4 text-note shadow-lift">
      <Info aria-hidden="true" size={22} weight="fill" className="shrink-0 text-ink" />
      <p className="min-w-0 flex-1 py-2 [overflow-wrap:anywhere]">{text}</p>
      {onDismiss && <DismissButton onDismiss={onDismiss} />}
    </div>
  );
}

/** The one way a notice is dismissed (an X in a 48 px circle): the sound notices use it too. */
export function DismissButton({ onDismiss }: { onDismiss: () => void }) {
  return (
    <button type="button" aria-label="Dismiss" onClick={onDismiss} className="grid size-12 shrink-0 place-items-center rounded-full border-2 border-edge-strong bg-raised hover:border-ink">
      <X aria-hidden="true" size={20} weight="bold" />
    </button>
  );
}

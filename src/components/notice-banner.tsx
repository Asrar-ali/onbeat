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
    <div className="flex items-center gap-3 rounded-card border border-edge bg-surface py-1 pr-2 pl-4 text-body shadow-lift max-sm:py-0 max-sm:text-label">
      <Info aria-hidden="true" size={20} className="shrink-0 text-muted" />
      <p className="min-w-0 flex-1 py-1 [overflow-wrap:anywhere] max-sm:py-2">{text}</p>
      {onDismiss && (
        <button type="button" aria-label="Dismiss" onClick={onDismiss} className="grid size-12 shrink-0 place-items-center rounded-full hover:bg-ground">
          <X aria-hidden="true" size={20} weight="bold" />
        </button>
      )}
    </div>
  );
}

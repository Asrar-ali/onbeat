"use client";

import { Info, X } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { Selectable } from "@/harness/input/selectable";

/** What the notice says after a profile was restored from an export. */
export const importedNotice = (name: string) => `Imported ${name}'s profile.`;

/**
 * A screen-wide notice under the top bar. Ones that can be dismissed have a close button; with `autoHideMs` they also
 * go by themselves, so a passing remark does not sit on the first screen with the other questions.
 */
export function Notice({ text, onDismiss, autoHideMs, scanFirst = false }: { text: string; onDismiss?: () => void; autoHideMs?: number; /** A notice a switch user must be able to dismiss: its Dismiss is a choice in "This screen". */ scanFirst?: boolean }) {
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
    <div className="flex items-center gap-3 rounded-card border-2 border-edge-strong bg-surface py-1 pr-2 pl-4 text-note shadow-lift [html[data-large-text]_&]:gap-2 [html[data-large-text]_&]:pl-3">
      {/* Larger text: no icon (the words are the notice) and a 48 px close button, so the words keep the width. */}
      <Info aria-hidden="true" size={22} weight="fill" className="shrink-0 text-ink [html[data-large-text]_&]:hidden" />
      <p className="min-w-0 flex-1 py-2 [overflow-wrap:anywhere]">{text}</p>
      {onDismiss && <DismissButton onDismiss={onDismiss} scan={scanFirst ? { group: "screen", order: -1 } : undefined} />}
    </div>
  );
}

const dismissClass = "grid size-12 [html[data-large-text]_&]:size-[48px] shrink-0 place-items-center rounded-full border-2 border-edge-strong bg-raised hover:border-ink";

/**
 * The one way a notice is dismissed (an X in a 48 px circle): the sound notices use it too.
 * `scan` makes it its own switch choice (the sound notices sit outside any scanned region and must be reachable first).
 */
export function DismissButton({ onDismiss, scan }: { onDismiss: () => void; scan?: { group: "cards" | "screen"; order: number } }) {
  const icon = <X aria-hidden="true" size={20} weight="bold" />;
  if (scan) {
    return (
      <Selectable group={scan.group} order={scan.order} aria-label="Dismiss" onSelect={onDismiss} className={dismissClass}>
        {icon}
      </Selectable>
    );
  }
  return (
    <button type="button" aria-label="Dismiss" onClick={onDismiss} className={dismissClass}>
      {icon}
    </button>
  );
}

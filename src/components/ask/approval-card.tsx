"use client";

import { useId } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import type { ProposedAction } from "@/harness/agent/types";
import { primaryButton, secondaryButton } from "../ui";

const WHAT_HAPPENS: Record<ProposedAction["tier"], string> = {
  read: "This only looks. Nothing changes.",
  draft: "This only writes words for you to read.",
  local: "This changes what is saved on this device.",
  external: "OnBeat sends nothing. Your own app opens, and you press send.",
};

/**
 * A question the person answers before anything happens. It shows everything that would go out
 * (the whole preview, not only the short summary), and "Do it" or "Don't".
 */
export function ApprovalCard({ action, token, onApprove, onDeny }: { action: ProposedAction; token: string; onApprove: (a: ProposedAction, token: string) => void; onDeny: (id: string) => void }) {
  const id = useId();
  const { adaptation } = useCapacity();
  const size = { minHeight: adaptation.targetPx };
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3 rounded-control border-2 border-ink bg-surface px-4 py-4 shadow-lift">
      <h3 id={`${id}-title`} className="text-body font-bold">
        Needs your OK
      </h3>
      <p id={`${id}-summary`} className="text-body break-words">
        {action.summary}
      </p>
      <div role="group" aria-labelledby={`${id}-preview-label`} className="flex flex-col gap-1">
        <p id={`${id}-preview-label`} className="text-label font-bold">
          Exactly what will go out
        </p>
        <pre tabIndex={0} className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-control border-2 border-edge bg-raised px-4 py-3 text-body font-sans">
          {action.preview}
        </pre>
      </div>
      <p className="text-label text-muted">{WHAT_HAPPENS[action.tier]}</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" data-scan-group="cards" aria-describedby={`${id}-summary`} style={size} className={primaryButton} onClick={() => onApprove(action, token)}>
          Do it
        </button>
        <button type="button" data-scan-group="cards" aria-describedby={`${id}-summary`} style={size} className={secondaryButton} onClick={() => onDeny(action.id)}>
          Don&apos;t
        </button>
      </div>
    </section>
  );
}

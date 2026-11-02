"use client";

import { CheckCircle } from "@phosphor-icons/react";
import { useCapacity } from "@/harness/ability/capacity-context";
import type { Handoff } from "@/harness/agent/types";
import { HANDOFF_AGAIN } from "./handoff";
import { secondaryButton } from "../ui";

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** What happened after a yes. A handoff can be opened again: a phone may block an app from opening on its own. */
export function ReceiptCard({ summary, at, handoff, onOpen }: { summary: string; at: number; handoff?: Handoff; onOpen?: (h: Handoff) => void }) {
  const { adaptation } = useCapacity();
  return (
    <section aria-label="Done" className="flex flex-col gap-2 rounded-control border-2 border-edge bg-raised px-4 py-3">
      <p className="flex items-start gap-2 text-body font-bold break-words">
        <CheckCircle aria-hidden="true" size={24} weight="fill" className="mt-0.5 shrink-0" />
        <span>
          Done at {time(at)}. {summary}
        </span>
      </p>
      {handoff && onOpen && (
        <div>
          <button type="button" style={{ minHeight: adaptation.targetPx }} className={secondaryButton} onClick={() => onOpen(handoff)}>
            {HANDOFF_AGAIN[handoff.kind]}
          </button>
        </div>
      )}
    </section>
  );
}

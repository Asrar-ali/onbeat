"use client";

import { CheckCircle } from "@phosphor-icons/react";
import { useCapacity } from "@/harness/ability/capacity-context";
import type { Handoff } from "@/harness/agent/types";
import { HANDOFF_AGAIN } from "./handoff";
import { Selectable } from "@/harness/input/selectable";
import { secondaryButton } from "../ui";

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** What happened after a yes. A handoff can be opened again: a phone may block an app from opening on its own. */
/** The summary of what was asked ("Save the script...") said as what happened ("Saved the script..."). */
const happened = (summary: string) => summary.replace(/^Save\b/, "Saved");

export function ReceiptCard({ id, summary, at, handoff, onOpen, onSeeScripts }: { id?: string; summary: string; at: number; handoff?: Handoff; onOpen?: (h: Handoff) => void; /** For a saved script: opens the person's scripts. */ onSeeScripts?: () => void }) {
  const { adaptation } = useCapacity();
  return (
    <section id={id} tabIndex={-1} aria-label="Done" className="flex flex-col gap-2 rounded-control border-2 border-edge bg-raised px-4 py-3 outline-none">
      <p className="flex items-start gap-2 text-body font-bold break-words">
        <CheckCircle aria-hidden="true" size={24} weight="fill" className="mt-0.5 shrink-0" />
        <span>{happened(summary)}</span>
      </p>
      <p className="text-label text-muted">Done at {time(at)}.</p>
      {handoff && onOpen && (
        <div>
          <button type="button" style={{ minHeight: adaptation.targetPx }} className={secondaryButton} onClick={() => onOpen(handoff)}>
            {HANDOFF_AGAIN[handoff.kind]}
          </button>
        </div>
      )}
      {onSeeScripts && (
        <div>
          <Selectable group="screen" order={0} style={{ minHeight: adaptation.targetPx }} className={secondaryButton} onSelect={onSeeScripts}>
            See your scripts
          </Selectable>
        </div>
      )}
    </section>
  );
}

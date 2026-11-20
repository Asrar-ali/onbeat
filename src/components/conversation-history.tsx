"use client";

import { useEffect, useRef } from "react";
import type { Turn } from "@/lib/types";
import { Sheet } from "./sheet";

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

/** The words on the button and menu entry that open the whole conversation. */
export const EARLIER_LABEL = "Earlier lines";

interface Props {
  open: boolean;
  onClose: () => void;
  turns: Turn[];
  partnerName: string;
}

/**
 * Every line of this conversation, oldest first and newest last, to read back. Read-only: nothing here is
 * spoken or changed. The newest line is shown when it opens.
 */
export function ConversationHistory({ open, onClose, turns, partnerName }: Props) {
  return (
    <Sheet open={open} onClose={onClose} title={EARLIER_LABEL} closeLabel="Close">
      <Lines turns={turns} partnerName={partnerName} />
    </Sheet>
  );
}

function Lines({ turns, partnerName }: { turns: Turn[]; partnerName: string }) {
  const end = useRef<HTMLLIElement>(null);
  // Opens at the newest line, which is what a person looking back came from.
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, []);
  if (turns.length === 0) return <p className="text-body">Nothing has been said yet.</p>;
  return (
    <>
      <p className="text-note text-muted">
        {turns.length} {turns.length === 1 ? "line" : "lines"}. The newest is last.
      </p>
      <ol aria-label="Lines, oldest first" className="flex flex-col gap-3">
        {turns.map((t, i) => {
          const mine = t.speaker === "user";
          return (
            <li key={t.id} ref={i === turns.length - 1 ? end : undefined} className={`flex flex-col gap-0.5 border-l-4 pl-3 ${mine ? "border-ink" : "border-partner"}`}>
              <span className={`text-label font-bold ${mine ? "" : "text-partner"}`}>
                {mine ? "You" : (t.via ?? partnerName)} <span className="font-medium text-muted">{time(t.at)}</span>
              </span>
              <span className="text-body break-words whitespace-pre-wrap [overflow-wrap:anywhere]">{t.text}</span>
            </li>
          );
        })}
      </ol>
    </>
  );
}

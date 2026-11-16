"use client";

import { useEffect, useRef, useState } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { Selectable } from "@/harness/input/selectable";
import { appendLedger, hashText } from "@/harness/ledger/ledger";
import type { Script } from "@/harness/scripts/store";
import type { KeyValue } from "@/lib/profiles/kv";
import { dangerQuietButton, primaryButton, secondaryButton } from "../ui";

interface Props {
  script: Script;
  profileId: string;
  /** Where the ledger is kept. The profile database when left out. */
  kv?: KeyValue;
  /** Says the words out loud. Returns whether they are being said. */
  onSay: (text: string, said?: () => void) => boolean;
  /** The person is done with the script (stopped, or finished and pressed Done). */
  onClose: () => void;
  /** Ends the speech now. */
  onStop: () => void;
  speaking: boolean;
  /** The id of the other person's latest line. A new one pauses the script so the replies can be used. */
  partnerLineId: string | null;
  /**
   * Tells the screen whether the big step is showing, so it can put the conversation away while it is
   * and bring it back while the script waits. Pass a stable function.
   */
  onStepping?: (stepping: boolean) => void;
  announce: (text: string) => void;
  /** False while off the record: the step is said and nothing is written to the ledger. */
  record?: boolean;
}

type Phase = "step" | "paused" | "done";

/**
 * Delivers a prepared script one step at a time: the step is big, Say it says it and moves on, Skip and
 * Back move without saying. When the other person speaks the script waits where it is, the normal
 * replies take over, and Back to my script picks it up at the same step.
 */
export function ScriptRunner({ script, profileId, kv, onSay, onClose, onStop, speaking, partnerLineId, onStepping, announce, record = true }: Props) {
  const { adaptation } = useCapacity();
  const [rawIndex, setIndex] = useState(0);
  const [rawPhase, setPhase] = useState<Phase>("step");
  // The line that was there when the script began is not an interruption; a newer one is.
  const [seenLine, setSeenLine] = useState(partnerLineId);
  if (partnerLineId !== seenLine) {
    setSeenLine(partnerLineId);
    if (partnerLineId !== null && rawPhase === "step") setPhase("paused");
  }

  const total = script.steps.length;
  // Whatever the state says, the step shown is always one the script has; with none, there is nothing left to say.
  const index = Math.min(rawIndex, Math.max(0, total - 1));
  const phase: Phase = total === 0 ? "done" : rawPhase;
  const stepping = phase === "step";

  const steppingRef = useRef(onStepping);
  useEffect(() => {
    steppingRef.current = onStepping;
  });
  useEffect(() => {
    steppingRef.current?.(stepping);
  }, [stepping]);
  useEffect(() => () => steppingRef.current?.(false), []);

  const sayRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (phase === "step") sayRef.current?.focus();
    else if (phase === "done") headingRef.current?.focus();
  }, [phase]);

  const goTo = (next: number) => {
    setIndex(next);
    announce(`${next + 1} of ${total}: ${script.steps[next]}`);
  };

  const advance = (said: boolean) => {
    if (index + 1 >= total) {
      setPhase("done");
      announce(said ? "Said. That's all of it." : "That's all of it.");
      return;
    }
    setIndex(index + 1);
    announce(`${said ? "Said. " : ""}${index + 2} of ${total}: ${script.steps[index + 1]}`);
  };

  const say = () => {
    const text = script.steps[index];
    // The ledger entry is written when the screen says the step was said (see below), not before.
    const said = () => {
      if (!record) return;
      void hashText(text)
        .then((textHash) => appendLedger(profileId, { at: Date.now(), kind: "spoken", how: "script", aiDrafted: script.aiDrafted === true, textHash, text }, kv))
        .catch(() => {});
    };
    if (!onSay(text, said)) {
      announce("Couldn't say that. Try again.");
      return;
    }
    advance(true);
  };

  const restart = () => {
    setIndex(0);
    setPhase("step");
    announce(`1 of ${total}: ${script.steps[0]}`);
  };

  const sayPx = Math.max(96, adaptation.targetPx + 24);
  const otherPx = Math.max(56, adaptation.targetPx);
  const stopButton = speaking && (
    <Selectable group="cards" order={-1} priority="stop" onSelect={onStop} className={`${secondaryButton} border-ink`} style={{ minHeight: otherPx }}>
      Stop
    </Selectable>
  );

  if (phase === "step") {
    return (
      <section aria-label={`Script: ${script.title}`} className="flex flex-col gap-4 rounded-card border border-edge bg-raised p-5 shadow-lift">
        <div className="flex flex-col gap-1">
          <p className="text-label font-bold whitespace-nowrap">{`${index + 1} of ${total}`}</p>
          <h2 ref={headingRef} tabIndex={-1} className="line-clamp-2 text-body font-bold break-words text-muted">
            {script.title}
          </h2>
        </div>
        <p className="text-[clamp(1.75rem,6vw,3rem)] leading-tight font-bold">{script.steps[index]}</p>
        {stopButton}
        <Selectable ref={sayRef} group="cards" order={0} onSelect={say} disabled={speaking} className={`${primaryButton} w-full text-reply`} style={{ minHeight: sayPx }}>
          Say it
        </Selectable>
        <div className={`grid gap-3 ${index > 0 ? "grid-cols-2" : "grid-cols-1"}`}>
          <Selectable group="cards" order={1} onSelect={() => advance(false)} className={secondaryButton} style={{ minHeight: otherPx }}>
            Skip
          </Selectable>
          {index > 0 && (
            <Selectable group="cards" order={2} onSelect={() => goTo(index - 1)} className={secondaryButton} style={{ minHeight: otherPx }}>
              Back
            </Selectable>
          )}
        </div>
        <Selectable group="cards" order={3} onSelect={onClose} className={`${dangerQuietButton} self-start`} style={{ minHeight: otherPx }}>
          Stop script
        </Selectable>
      </section>
    );
  }

  if (phase === "paused") {
    return (
      <section aria-label={`Script: ${script.title}`} className="flex flex-col gap-3 rounded-card border border-edge bg-raised p-4 shadow-lift">
        <p className="text-body font-bold">{`Your script "${script.title}" is paused at step ${index + 1} of ${total}.`}</p>
        <div className="flex flex-wrap gap-3">
          <Selectable
            group="cards"
            order={0}
            onSelect={() => {
              setPhase("step");
              announce(`${index + 1} of ${total}: ${script.steps[index]}`);
            }}
            className={primaryButton}
            style={{ minHeight: otherPx }}
          >
            Back to my script
          </Selectable>
          <Selectable group="cards" order={1} onSelect={onClose} className={secondaryButton} style={{ minHeight: otherPx }}>
            Stop script
          </Selectable>
        </div>
      </section>
    );
  }

  return (
    <section aria-label={`Script: ${script.title}`} className="flex flex-col gap-3 rounded-card border border-edge bg-raised p-4 shadow-lift">
      <h2 ref={headingRef} tabIndex={-1} className="text-body font-bold">
        {script.title}
      </h2>
      <p className="text-body font-bold">That&apos;s all of it.</p>
      <div className="flex flex-wrap gap-3">
        <Selectable group="cards" order={0} onSelect={onClose} className={primaryButton} style={{ minHeight: otherPx }}>
          Done
        </Selectable>
        <Selectable group="cards" order={1} onSelect={restart} className={secondaryButton} style={{ minHeight: otherPx }}>
          Start again
        </Selectable>
      </div>
    </section>
  );
}

"use client";

import { useEffect, useRef } from "react";
import { Selectable } from "@/harness/input/selectable";
import type { FloorTone } from "@/lib/settings";

/**
 * Fixed lines for taking part while a reply is still being typed. No model picks them, so they are
 * the same on every screen and every visit. The first is the hold line that auto-hold says.
 */
export const FLOOR_LINES: Record<FloorTone, readonly string[]> = {
  polite: ["Please wait, I'm typing.", "Mm-hmm.", "Ha!", "Wait, I have more.", "Going back to what you said."],
  casual: ["Hold on, typing.", "Mm-hmm.", "Ha!", "Wait, more coming.", "Back to that."],
};

export const holdLine = (tone: FloorTone): string => FLOOR_LINES[tone][0];

/**
 * One tap says the line. Always shown, even while typing on a phone: that is when it is needed.
 * The chips wrap onto a second row on phones, so none is out of sight or behind a sideways scroll.
 * From 1024 px the chips are a little tighter so the longest set still fits the tray in one row.
 */
export function FloorBar({ tone, onSay }: { tone: FloorTone; onSay: (text: string) => void }) {
  return (
    // The chips wrap to a second row on a narrow phone, so every one is on screen without scrolling sideways (UX-18).
    <div role="group" aria-label="Say right away" className="flex flex-wrap gap-2 max-sm:gap-1.5 lg:gap-1.5">
      {FLOOR_LINES[tone].map((line, i) => (
        <Selectable
          key={line}
          group="floor"
          order={i}
          onSelect={() => onSay(line)}
          className="min-h-12 min-w-11 rounded-full border-2 border-edge bg-raised px-4 max-sm:min-h-11 max-sm:px-2 max-sm:text-[0.875rem] lg:px-3 text-label font-semibold shadow-lift transition-[border-color] duration-150 hover:border-ink/50 active:translate-y-px"
        >
          {line}
        </Selectable>
      ))}
    </div>
  );
}

/**
 * Says the hold line once for each turn the other person takes, when the user starts typing while
 * they are still talking. Not while a line of the user's own is being spoken: that would cut it off.
 * A turn is over when it becomes a line (`turnKey` changes), not when their live caption goes empty:
 * the caption can blink empty mid-turn, and the hold must not be said again then.
 */
export function useAutoHold({
  enabled,
  partnerTalking,
  turnKey,
  typed,
  speaking,
  onHold,
}: {
  enabled: boolean;
  /** The other person is part-way through a turn. */
  partnerTalking: boolean;
  /** Names the last turn of theirs that finished; it changes when another does (or one carries on). */
  turnKey: string;
  typed: string;
  speaking: boolean;
  onHold: () => void;
}) {
  const heldThisTurn = useRef(false);
  const lastTyped = useRef(typed);
  const onHoldRef = useRef(onHold);
  useEffect(() => {
    onHoldRef.current = onHold;
  });
  useEffect(() => {
    heldThisTurn.current = false;
  }, [turnKey]);
  useEffect(() => {
    const before = lastTyped.current;
    lastTyped.current = typed;
    // Typing is a change to the box, not the box merely having words in it when they begin to talk.
    if (!enabled || !partnerTalking || speaking || heldThisTurn.current || typed === "" || typed === before) return;
    heldThisTurn.current = true;
    onHoldRef.current();
  }, [enabled, partnerTalking, speaking, typed]);
}

"use client";

import { CaretDown } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { Selectable } from "@/harness/input/selectable";
import { PictureCue } from "@/lib/pictures/picture-cue";
import { chip, chipGap } from "./chip";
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

/** The same words with case, punctuation and spacing ignored, so "Mm-hmm." and the reaction "Mm-hmm" count as one. */
const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * One tap says the line. Always shown, even while typing on a phone: that is when it is needed.
 * One row: the hold line (always first, always in the same place) and a "More" button that opens the other lines in place,
 * so the row never takes the room the replies need. A line that is also one of the quick reactions is left out here.
 * The lines stay in the same order whether they are open or not.
 */
export function FloorBar({ tone, onSay, duplicatesOf = [] }: { tone: FloorTone; onSay: (text: string) => void; duplicatesOf?: readonly string[] }) {
  const [open, setOpen] = useState(false);
  const taken = new Set(duplicatesOf.map(plain));
  const lines = FLOOR_LINES[tone].filter((line, i) => i === 0 || !taken.has(plain(line)));
  return (
    // 10 px between lines on a phone, 12 px on a tablet: a tap in the gap must not speak a line. From 1024 px (a mouse, a narrow column) it is 6 px, which "Did you mean?" relies on (input.spec).
    <div role="group" aria-label="Say right away" className={`flex flex-wrap ${chipGap} lg:gap-1.5`}>
      {lines.map((line, i) => (
        <Selectable
          key={line}
          group="floor"
          order={i}
          onSelect={() => onSay(line)}
          // The hidden attribute (not a class): a switch's scan skips what is hidden, so it never lands on, or says, a phrase that is not on screen.
          hidden={i > 0 && !open}
          className={`${chip} min-w-11 font-semibold max-[24rem]:px-3`}
        >
          <PictureCue text={line} line className="mr-2 inline-block" />
          {line}
        </Selectable>
      ))}
      {lines.length > 1 && (
        <Selectable
          group="floor"
          order={lines.length}
          onSelect={() => setOpen((v) => !v)}
          aria-expanded={open}
          // Focus stays where it is (the type box) until the click lands: leaving it brings the reactions back above and moves this button between mouse down and up, as with "They said".
          onMouseDown={(e) => e.preventDefault()}
          aria-label={open ? "Fewer phrases" : "More phrases"}
          className={`${chip} flex min-w-11 items-center gap-1.5 font-bold max-[24rem]:px-3`}
        >
          {/* On the narrowest phones the caret alone keeps "More" on the same row as the first line. */}
          <span className="max-[24rem]:sr-only">{open ? "Fewer" : "More"}</span>
          <CaretDown aria-hidden="true" size={16} weight="bold" className={open ? "rotate-180" : undefined} />
        </Selectable>
      )}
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

"use client";

import { SpeakerHigh } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { Selectable, useSelectable } from "@/harness/input/selectable";

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSpeak: (text: string) => void;
  onFocusReplies: () => void;
  /** Shown before the box, such as "+ They said". */
  before?: ReactNode;
  /** Shown on the label's row above the box (right-aligned), so on a phone the box keeps the whole row beside Speak. */
  above?: ReactNode;
}

export function Composer({ value, onChange, onSpeak, onFocusReplies, before, above }: Props) {
  const hand = useCapacity().adaptation.oneHand;
  const { register, size } = useSelectable<HTMLInputElement>({ group: "composer", order: 1 });
  const input = (
    <input
      ref={register}
      style={size}
      id="composer"
      name="reply"
      type="text"
      autoComplete="off"
      enterKeyHint="send"
      placeholder="Type to say it"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        // Escape is handled once, by the screen's global shortcut handler.
        if (e.key === "ArrowUp") {
          e.preventDefault();
          onFocusReplies();
        }
      }}
      className="min-h-14 min-w-32 flex-1 max-sm:min-w-0 rounded-control border-2 border-muted bg-raised px-4 text-body text-ink placeholder:text-muted"
    />
  );
  const speak = (
    <Selectable
      group="composer"
      order={2}
      type="submit"
      className={`flex min-h-14 items-center justify-center gap-2 rounded-control border-2 border-ink bg-ink px-5 text-body font-bold text-ground transition-[transform] duration-150 active:translate-y-px ${
        hand ? "min-w-0 flex-1" : "shrink-0 max-[24rem]:px-4"
      }`}
    >
      {/* Narrow phones drop the speaker icon, not the word, so the type box keeps room and the button still says "Speak" (UX-18). */}
      <SpeakerHigh aria-hidden="true" size={22} weight="bold" className={hand ? undefined : "max-[24rem]:hidden"} />
      <span>Speak</span>
    </Selectable>
  );
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSpeak(value);
      }}
    >
      {above ? (
        // The buttons stay while typing (only the words are hidden), so They said and Words are always in the same place.
        <div className="flex items-center gap-2">
          <label htmlFor="composer" className="typing-quiet mr-auto text-label text-muted max-[24rem]:sr-only">
            Type a reply
          </label>
          <div className="ml-auto flex gap-2">{above}</div>
        </div>
      ) : (
        <label htmlFor="composer" className="typing-quiet text-label text-muted">
          Type a reply
        </label>
      )}
      {/* One row on phones, so it keeps the height of the "What they said" box that replaces it. */}
      {hand ? (
        // One hand: the box has the full width; the buttons are in the half that hand reaches.
        <div className="flex flex-col gap-3">
          {input}
          <div data-one-hand={hand} className={`flex w-1/2 gap-3 ${hand === "right" ? "ml-auto" : "mr-auto"}`}>
            {before}
            {speak}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-3 max-sm:flex-nowrap">
          {before}
          {input}
          {speak}
        </div>
      )}
    </form>
  );
}

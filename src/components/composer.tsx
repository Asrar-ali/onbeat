"use client";

import { SpeakerHigh } from "@phosphor-icons/react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { Selectable, useSelectable } from "@/harness/input/selectable";
import { useIsTight } from "@/lib/use-tight-screen";

const MAX_LINES = 3;
const lineHeightOf = (el: HTMLElement) => parseFloat(getComputedStyle(el).lineHeight) || 30;

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSpeak: (text: string) => void;
  onFocusReplies: () => void;
  /** Shown before the box, such as "+ They said". */
  before?: ReactNode;
  /** Shown on the label's row above the box (right-aligned), so on a phone the box keeps the whole row beside Speak. */
  above?: ReactNode;
  /** Word suggestions, directly above the box. */
  predictions?: ReactNode;
  /** Where the caret is, after every change and move, with the text it is in. */
  onCaret?: (at: number, value: string) => void;
  /** Puts the caret here once, after the text was changed from outside (a chosen suggestion). A new object moves it again. */
  caretTo?: { at: number } | null;
}

export function Composer({ value, onChange, onSpeak, onFocusReplies, before, above, predictions, onCaret, caretTo }: Props) {
  const hand = useCapacity().adaptation.oneHand;
  const tight = useIsTight();
  const { register, size } = useSelectable<HTMLTextAreaElement>({ group: "composer", order: 1 });
  const own = useRef<HTMLTextAreaElement | null>(null);
  // An input method (Japanese, Chinese, a voice dictation) is still building a word: nothing is suggested until it ends.
  const [composing, setComposing] = useState(false);
  const [focused, setFocused] = useState(false);
  useLayoutEffect(() => {
    if (caretTo && own.current) own.current.setSelectionRange(caretTo.at, caretTo.at);
  }, [caretTo]);
  // Grows with what is typed, up to three lines, so the start of a sentence is still on screen when the end is typed.
  useLayoutEffect(() => {
    const el = own.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight + 4, MAX_LINES * lineHeightOf(el) + 28)}px`;
  }, [value]);
  const input = (
    <textarea
      ref={(node) => {
        own.current = node;
        register(node);
      }}
      style={size}
      id="composer"
      name="reply"
      rows={1}
      autoComplete="off"
      enterKeyHint="send"
      // Shorter on a tight screen (larger text, a small phone), where the box is narrow and the longer one was cut to "Type".
      placeholder={tight ? "Type here" : "Type to say it"}
      value={value}
      onChange={(e) => {
        onChange(e.target.value);
        onCaret?.(e.target.selectionStart, e.target.value);
      }}
      onSelect={(e) => onCaret?.(e.currentTarget.selectionStart, e.currentTarget.value)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onCompositionStart={() => setComposing(true)}
      onCompositionEnd={() => setComposing(false)}
      onKeyDown={(e) => {
        // Enter says it (Shift+Enter starts a new line), but not while an input method is still composing a word.
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onSpeak(value);
          return;
        }
        // Escape is handled once, by the screen's global shortcut handler. Up leaves the box unless a line break was typed, so it still moves inside a longer text.
        if (e.key === "ArrowUp" && !value.includes("\n")) {
          e.preventDefault();
          onFocusReplies();
        }
      }}
      className="min-h-14 [html[data-xlarge-text]_&]:min-h-12 min-w-0 flex-1 resize-none rounded-control border-2 border-muted bg-raised px-4 py-3 text-body text-ink placeholder:text-muted"
    />
  );
  const speak = (
    <Selectable
      group="composer"
      order={2}
      type="submit"
      className={`flex min-h-14 [html[data-xlarge-text]_&]:min-h-12 items-center justify-center gap-2 rounded-control border-2 border-ink bg-ink px-5 [html[data-large-text]_&]:px-3 text-body font-bold text-ground transition-[transform] duration-150 active:translate-y-px ${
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
          <label htmlFor="composer" className="typing-quiet mr-auto text-label text-muted max-[24rem]:sr-only [html[data-large-text]_&]:sr-only">
            Type a reply
          </label>
          <div className="ml-auto flex flex-wrap gap-2">{above}</div>
        </div>
      ) : (
        <label htmlFor="composer" className="typing-quiet text-label text-muted">
          Type a reply
        </label>
      )}
      {/* The row is there from the moment the box is used, so the first letter typed does not move it. */}
      {predictions !== undefined && (focused || value !== "") && <div className="flex min-h-12 items-center">{!composing && predictions}</div>}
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
        <div className="flex items-end gap-3 [html[data-large-text]_&]:gap-2 [html[data-xlarge-text]_&]:flex-col [html[data-xlarge-text]_&]:items-stretch">
          {before}
          {input}
          {speak}
        </div>
      )}
    </form>
  );
}

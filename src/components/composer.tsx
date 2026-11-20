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
  useLayoutEffect(() => {
    if (caretTo && own.current) own.current.setSelectionRange(caretTo.at, caretTo.at);
  }, [caretTo]);
  // Grows with what is typed, up to three lines, so the start of a sentence is still on screen when the end is typed.
  const frame = useRef<HTMLDivElement | null>(null);
  // The box is measured again when the text size changes (a 1rem probe is watched), not only when its text does.
  const probe = useRef<HTMLSpanElement | null>(null);
  const [rem, setRem] = useState("");
  useLayoutEffect(() => {
    const el = probe.current;
    const box = frame.current;
    if (!el || !box || typeof ResizeObserver === "undefined") return;
    // Also when the box gets narrower or wider (the buttons beside it change with the text size): its lines re-wrap.
    const watch = new ResizeObserver(() => setRem(`${Math.round(el.getBoundingClientRect().height)}x${Math.round(box.getBoundingClientRect().width)}`));
    watch.observe(el);
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    const el = own.current;
    if (!el) return;
    const pad = 22;
    const line = lineHeightOf(el);
    el.style.paddingBlock = "";
    el.style.height = "auto";
    const content = el.scrollHeight - pad;
    if (content > MAX_LINES * line) {
      // Longer than three lines: the padding moves from the text box to its frame, so a line scrolled out of sight is cut cleanly at the box's edge, not half showing above the first full line.
      el.style.paddingBlock = "0px";
      el.style.height = `${MAX_LINES * line}px`;
      frame.current?.setAttribute("data-scroll", "");
    } else {
      el.style.height = `${Math.max(line, content) + pad}px`;
      frame.current?.removeAttribute("data-scroll");
    }
  }, [value, rem]);
  const input = (
    // The frame is this box, and the ring when the text box has focus; the text box inside has no padding, so what has scrolled out of it is cut cleanly at its edge.
    <div
      ref={frame}
      style={size}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
          own.current?.focus();
        }
      }}
      className="relative flex min-h-14 [html[data-xlarge-text]_&]:min-h-12 min-w-0 flex-1 cursor-text items-center rounded-control border-2 border-muted bg-raised px-4 data-[scroll]:py-[11px] has-[textarea:focus-visible]:outline-[3px] has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-cue has-[textarea:focus-visible]:shadow-[0_0_0_2px_var(--ink)]"
    >
    <span ref={probe} aria-hidden="true" className="pointer-events-none invisible absolute h-[1rem] w-px" />
    <textarea
      ref={(node) => {
        own.current = node;
        register(node);
      }}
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
      className="min-w-0 flex-1 resize-none bg-transparent px-0 py-[11px] text-body text-ink outline-none! placeholder:text-muted focus-visible:shadow-none!"
    />
    </div>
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
      className="group/composer flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        onSpeak(value);
      }}
    >
      {above ? (
        // The buttons stay while typing (only the words are hidden), so They said and Words are always in the same place.
        <div data-keyboard-hide className="flex items-center gap-2">
          {/* Visible, as it is the box's only name once the placeholder is gone (not at larger text, where the buttons need the row; the placeholder says it then): on the narrowest phones just "Reply" (the name read out is still "Type a reply"). */}
          <label htmlFor="composer" className="typing-quiet mr-auto min-w-0 text-label text-muted [html[data-large-text]_&]:sr-only">
            <span className="max-[24rem]:sr-only">Type a </span>
            <span className="max-[24rem]:capitalize">reply</span>
          </label>
          <div className="ml-auto flex min-w-0 flex-wrap justify-end gap-2">{above}</div>
        </div>
      ) : (
        <label htmlFor="composer" className="typing-quiet text-label text-muted">
          Type a reply
        </label>
      )}
      {/* The row appears with the first letter and then keeps its height while typing (an empty box keeps the tray as small as it was). */}
      {/* While the box is in use the row is kept, even with nothing to suggest (except on a short screen, where every row counts), so the suggestions coming and going do not move the buttons above it. */}
      {predictions !== undefined && <div className={`min-h-12 items-center ${predictions || value !== "" ? "flex" : "hidden group-has-[#composer:focus]/composer:flex [html[data-tight]_&]:group-has-[#composer:focus]/composer:hidden"}`}>{!composing && predictions}</div>}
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

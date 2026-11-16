"use client";

import { Plus } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { Selectable, useSelectable } from "@/harness/input/selectable";

/** Opens the box for typing what the other person said. `compact` is a square + button, so the type box keeps its width on phones. */
export function TheySaidButton({ onOpen, compact = false, dense = false }: { onOpen: () => void; compact?: boolean; dense?: boolean }) {
  return (
    <Selectable
      group="composer"
      order={0}
      onSelect={onOpen}
      // Focus stays in "Type a reply" until the click lands: on phones, leaving it brings the reactions back
      // and moves this button between mouse down and up.
      onMouseDown={(e) => e.preventDefault()}
      className={`flex ${dense ? "min-h-12" : "min-h-14"} shrink-0 items-center gap-2 rounded-control border-2 border-edge-strong bg-raised text-label font-bold text-ink shadow-lift transition-[border-color] duration-150 hover:border-ink ${
        compact ? "w-14 justify-center" : "px-4 max-[24rem]:px-2.5"
      }`}
    >
      <Plus aria-hidden="true" size={compact ? 22 : 18} weight="bold" />
      {/* Larger text: the plus alone (the button's name is unchanged), so Words and the type row still fit one beside the other. */}
      <span className={compact ? "sr-only" : "[html[data-large-text]_&]:sr-only"}>They said</span>
    </Selectable>
  );
}

/**
 * One line for what the other person said. It has the same shape as the type row (a label above
 * one row), so opening it doesn't move the replies. Enter adds the line; Escape or Cancel closes it.
 */
export function TheySaidForm({ onSubmit, onClose }: { onSubmit: (text: string) => void; onClose: (added?: boolean) => void }) {
  const [value, setValue] = useState("");
  const { register, size } = useSelectable<HTMLInputElement>({ group: "composer", order: 0 });
  const own = useRef<HTMLInputElement | null>(null);
  // Focus without scrolling: the box is in the pinned type row, always on screen, and the tray would otherwise scroll its replies away to "reveal" it.
  useEffect(() => {
    own.current?.focus({ preventScroll: true });
  }, []);
  return (
    <form
      className="flex flex-col gap-2 border-l-4 border-partner pl-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!value.trim()) return;
        onSubmit(value);
        // `added`: closed because the line was added, so focus need not return to the reply box (UX-20).
        onClose(true);
      }}
      onKeyDown={(e) => {
        // Handled here, so the screen's own Escape (stop speaking, clear the reply box) doesn't run too.
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      {/* The same two rows as the type row (a label row with the small button, then the box with the big one), so swapping them moves nothing, and the box keeps the whole width beside Add even at 320 px. */}
      {/* typing-quiet: on short screens this label and the type box's are not shown (globals.css), so swapping them moves nothing. */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2">
        <label htmlFor="partner-input" className="typing-quiet col-start-1 row-start-1 text-label font-bold text-partner">
          What they said
        </label>
        <input
          ref={(node) => {
            own.current = node;
            register(node);
          }}
          style={size}
          id="partner-input"
          name="partner"
          type="text"
          autoComplete="off"
          placeholder="Type what they said…"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="col-start-1 row-start-2 min-h-14 min-w-0 rounded-control border-2 border-muted bg-raised px-4 text-body text-ink placeholder:text-muted"
        />
        <Selectable group="composer" order={1} type="submit" className="col-start-2 row-start-2 min-h-14 rounded-control border-2 border-ink bg-ink px-5 text-body font-bold text-ground shadow-lift transition-[transform] duration-150 active:translate-y-px">
          Add
        </Selectable>
        <Selectable group="composer" order={2} onSelect={() => onClose()} className="col-start-2 row-start-1 min-h-12 justify-self-end rounded-control border-2 border-edge-strong bg-raised px-5 text-label font-bold shadow-lift transition-[border-color] duration-150 hover:border-ink">
          Cancel
        </Selectable>
      </div>
    </form>
  );
}

"use client";

import { FileText } from "@phosphor-icons/react";

/** The button in the top bar that opens Read a letter or form. A round icon, like Settings, with the name for screen readers. */
export function ReadFillEntry({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      aria-label="Read a letter or form"
      title="Read a letter or form"
      onClick={onOpen}
      className="grid size-12 shrink-0 place-items-center rounded-full border-2 border-edge bg-raised shadow-lift transition-[border-color] duration-150 hover:border-ink"
    >
      <FileText aria-hidden="true" size={22} />
    </button>
  );
}

import type { ReactNode } from "react";
import { Check } from "@phosphor-icons/react";

/** A tap-first choice: a toggle button, 48 px tall. A tick as well as the colour shows it is on. */
export function ChoiceChip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`press flex min-h-12 items-center gap-2 rounded-full border-2 px-4 text-body font-bold shadow-lift ${
        pressed ? "border-ink bg-ink text-ground" : "border-edge-strong bg-raised text-ink hover:border-ink"
      }`}
    >
      {pressed && <Check aria-hidden="true" size={18} weight="bold" />}
      {children}
    </button>
  );
}

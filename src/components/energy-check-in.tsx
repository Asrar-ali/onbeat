"use client";

import type { Energy } from "@/harness/ability/types";
import { useScanRegion } from "@/harness/input/selectable";
import { quietButton } from "./ui";

const CHOICES: { energy: Energy; label: string }[] = [
  { energy: "good", label: "Good" },
  { energy: "okay", label: "Okay" },
  { energy: "low", label: "Low" },
];

interface Props {
  onPick: (energy: Energy) => void;
  /** Nothing is saved; the question is not asked again today. */
  onSkip: () => void;
}

/** One tap, once a day: how much energy there is today. */
export function EnergyCheckIn({ onPick, onSkip }: Props) {
  // A question like any other: a switch reaches it in the Questions group.
  const region = useScanRegion<HTMLDivElement>("cards");
  return (
    <div ref={region} role="group" aria-labelledby="energy-heading" className="flex flex-col gap-3 rounded-2xl border-2 border-edge bg-raised p-4 shadow-lift">
      <p id="energy-heading" className="text-reply font-bold">
        How is your energy today?
      </p>
      <div className="grid grid-cols-3 gap-3">
        {CHOICES.map(({ energy, label }) => (
          <button
            key={energy}
            type="button"
            onClick={() => onPick(energy)}
            className="min-h-[4.5rem] rounded-2xl border-2 border-ink bg-surface px-3 text-reply font-bold shadow-lift transition-[transform] duration-150 active:translate-y-px"
          >
            {label}
          </button>
        ))}
      </div>
      <button type="button" onClick={onSkip} className={`${quietButton} self-start`}>
        Skip
      </button>
    </div>
  );
}

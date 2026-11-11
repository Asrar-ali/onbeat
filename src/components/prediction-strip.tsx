"use client";

import { Selectable } from "@/harness/input/selectable";
import type { Prediction } from "@/lib/predict/model";

interface Props {
  chips: Prediction[];
  onPick: (word: string) => void;
}

/** Up to three word suggestions above the type box. Tapping one adds it and a space; nothing else is ever changed. */
export function PredictionStrip({ chips, onPick }: Props) {
  if (!chips.length) return null;
  return (
    <div role="group" aria-label="Word suggestions" className="flex flex-wrap gap-2">
      {chips.map((c, i) => (
        <Selectable
          key={c.word}
          group="predict"
          order={i}
          label={c.word}
          aria-label={`Add ${c.word}`}
          // Keeps the cursor in the box, so the keyboard stays up on a phone.
          onMouseDown={(e) => e.preventDefault()}
          onSelect={() => onPick(c.word)}
          className="min-h-12 rounded-control border-2 border-edge-strong bg-raised px-4 text-body font-bold text-ink"
        >
          {c.word}
        </Selectable>
      ))}
    </div>
  );
}

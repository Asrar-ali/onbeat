"use client";

import { setPredictOn, usePredictOn } from "@/lib/predict/setting";

/** The switch for word suggestions while typing. On unless turned off. */
export function PredictSetting() {
  const on = usePredictOn();
  return (
    <div className="flex flex-col gap-1">
      <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => setPredictOn(e.target.checked)}
          aria-describedby="predict-hint"
          className="size-6 shrink-0 accent-ink"
        />
        Word suggestions while typing
      </label>
      <p id="predict-hint" className="text-note text-muted">
        Shows up to three words above the box. They come from the lines you say on this device, and a built-in word list. Nothing is sent anywhere, and your typing only changes when you tap a word. Nothing is learned off the record.
      </p>
    </div>
  );
}

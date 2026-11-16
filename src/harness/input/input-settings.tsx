"use client";

import type { AbilityProfile } from "@/harness/ability/types";
import { DWELL_MS, LONG_PRESS_MS, SCAN_MS, SELECT_DEBOUNCE_MS, setDwellMs, setLongPressMs, setScanMode, setScanMs, setSelectDebounceMs, type ScanMode } from "@/lib/settings";
import { SCAN_LIT } from "@/components/settings-sections";
import { useInputSettings } from "./use-input-settings";

const MODE_LABELS: Record<ScanMode, { name: string; hint: string }> = {
  auto: { name: "Moves by itself", hint: "The highlight moves on its own. Press any key or the Select area to choose." },
  step: { name: "One press at a time", hint: "Space or the right or down arrow moves the highlight. Enter chooses." },
};

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} seconds`;

function Slider({ id, label, hint, range, value, onChange }: { id: string; label: string; hint: string; range: { min: number; max: number }; value: number; onChange: (ms: number) => void }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-label font-bold">
        {label}: {seconds(value)}
      </label>
      <input
        id={id}
        type="range"
        min={range.min}
        max={range.max}
        step={100}
        value={value}
        aria-valuetext={seconds(value)}
        aria-describedby={`${id}-hint`}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-12 w-full accent-ink"
      />
      <p id={`${id}-hint`} className="text-note text-muted">
        {hint}
      </p>
    </div>
  );
}

/** Scan speed and mode for a switch, and dwell time for hovering or looking. Shows only what the person's input needs. */
export function InputSettings({ input }: { input: AbilityProfile["input"] }) {
  const { scanMode, scanMs, dwellMs, longPressMs, selectDebounceMs } = useInputSettings();
  if (input === "switch") {
    return (
      <>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-label font-bold">How scanning moves</legend>
          {(Object.keys(MODE_LABELS) as ScanMode[]).map((mode) => (
            <div key={mode} className="flex flex-col">
              <label className={`flex min-h-12 cursor-pointer items-center gap-3 text-body ${SCAN_LIT}`}>
                <input
                  type="radio"
                  name="scan-mode"
                  value={mode}
                  checked={scanMode === mode}
                  onChange={() => setScanMode(mode)}
                  aria-describedby={`scan-mode-${mode}`}
                  className="size-6 shrink-0 accent-ink"
                />
                {MODE_LABELS[mode].name}
              </label>
              <p id={`scan-mode-${mode}`} className="pl-9 text-note text-muted">
                {MODE_LABELS[mode].hint}
              </p>
            </div>
          ))}
        </fieldset>
        {scanMode === "auto" && (
          <Slider id="scan-speed" label="Scan speed" hint="How long the highlight stays on each choice." range={SCAN_MS} value={scanMs} onChange={setScanMs} />
        )}
        <Slider id="long-press" label="Hold to finish typing" hint="Hold the switch this long to leave a text box." range={LONG_PRESS_MS} value={longPressMs} onChange={setLongPressMs} />
        <Slider id="select-pause" label="Pause after a press" hint="Presses closer together than this count as one." range={SELECT_DEBOUNCE_MS} value={selectDebounceMs} onChange={setSelectDebounceMs} />
      </>
    );
  }
  if (input === "dwell") {
    return <Slider id="dwell-time" label="Dwell time" hint="How long to hold still on a choice to pick it. Moving away cancels it." range={DWELL_MS} value={dwellMs} onChange={setDwellMs} />;
  }
  return null;
}

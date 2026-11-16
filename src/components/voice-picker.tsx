"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ACCENTS, ENGINES, GENDERS, ON_DEVICE_AI_SIZE_NOTICE, SPEEDS, engineOf, normalizeChoice, sampleText, speedValue, stylesFor, voiceId, withEngine, type VoiceChoice, type EngineChoice } from "@/lib/voice/choices";
import type { VoiceEngine, VoiceMode } from "@/lib/voice/engine";
import { hint, primaryButton, screenCard, secondaryButton } from "./ui";

interface PickerProps {
  value: VoiceChoice;
  onChange: (v: VoiceChoice) => void;
  name: string;
  voice: VoiceEngine | null;
  mode: VoiceMode;
  progress: number;
}

function Choice<T extends string>({ legend, name, options, value, onPick }: { legend: string; name: string; options: { value: T; label: string }[]; value: string; onPick: (v: T) => void }) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-label font-bold">{legend}</legend>
      <div className="flex flex-wrap gap-x-6">
        {options.map((o) => (
          <label key={o.value} className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onPick(o.value)} className="size-6 shrink-0 accent-ink" />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Where the voice is made. Each option says what it is; the on-device AI voice says how big its download is. */
function EngineChoices({ name, value, onPick }: { name: string; value: EngineChoice; onPick: (v: EngineChoice) => void }) {
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-label font-bold">Where your voice comes from</legend>
      {ENGINES.map((o) => (
        <div key={o.value} className="flex flex-col">
          <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onPick(o.value)}
              aria-describedby={`${name}-${o.value}`}
              className="size-6 shrink-0 accent-ink"
            />
            {o.label}
          </label>
          <p id={`${name}-${o.value}`} className={`${hint} ml-9`}>
            {o.hint}
            {o.value === "on-device-ai" && (
              <>
                {" "}
                <span>{ON_DEVICE_AI_SIZE_NOTICE}</span>
              </>
            )}
          </p>
        </div>
      ))}
    </fieldset>
  );
}

/** Voice, accent, style and speed, with a sample to hear the choice before keeping it. */
export function VoicePicker({ value, onChange, name, voice, mode, progress }: PickerProps) {
  const id = useId();
  const set = (patch: Partial<VoiceChoice>) => onChange(normalizeChoice({ ...value, ...patch }));
  const loading = mode === "loading";
  const engine = engineOf(value);
  const pickEngine = (next: EngineChoice) => {
    // Chosen now, so the sample is in that voice, and the on-device AI voice starts its one-time download.
    voice?.setEngine(next);
    onChange(withEngine(value, next));
  };
  // A voice's first sample downloads its file, which can take a few seconds.
  const [preparing, setPreparing] = useState(false);
  // The "may not match" note is for a sample that played in the device's voice: it says so after Play a sample, not before.
  const [sampled, setSampled] = useState(false);
  // Accent, style and speed are folded behind a summary: most people keep what they were given.
  const [changing, setChanging] = useState(false);
  const playSample = async () => {
    if (!voice || preparing) return;
    setPreparing(true);
    try {
      await voice.sample(sampleText(name), { voice: voiceId(value), speed: speedValue(value) });
      setSampled(true);
    } finally {
      setPreparing(false);
    }
  };
  const optionLabel = <T extends string>(options: { value: T; label: string }[], v: string) => options.find((o) => o.value === v)?.label ?? v;
  const summary = [engine === "device" ? null : `${optionLabel(ACCENTS, value.accent)} accent, ${optionLabel(stylesFor(value.gender, value.accent), value.style).toLowerCase()} style`, `${optionLabel(SPEEDS, value.speed).toLowerCase()} speed`].filter(Boolean).join(", ");
  return (
    <div className="flex flex-col gap-5">
      <EngineChoices name={`${id}-engine`} value={engine} onPick={pickEngine} />
      {engine === "device" ? <p className={hint}>Your device chooses how it sounds. Gender, accent and style are not used.</p> : <Choice legend="Voice type" name={`${id}-gender`} options={GENDERS} value={value.gender} onPick={(gender) => set({ gender })} />}
      {changing ? (
        <>
          {engine !== "device" && (
            <>
              <Choice legend="Accent" name={`${id}-accent`} options={ACCENTS} value={value.accent} onPick={(accent) => set({ accent })} />
              <Choice legend="Style" name={`${id}-style`} options={stylesFor(value.gender, value.accent)} value={value.style} onPick={(style) => set({ style })} />
            </>
          )}
          <Choice legend="Speed" name={`${id}-speed`} options={SPEEDS} value={value.speed} onPick={(speed) => set({ speed })} />
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 basis-48 text-body">{summary}</p>
          <button type="button" aria-expanded={false} onClick={() => setChanging(true)} className={secondaryButton}>
            Change
          </button>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <button
          type="button"
          disabled={loading || !voice}
          // Not disabled while preparing: that would drop a keyboard user's focus.
          aria-disabled={preparing || undefined}
          onClick={() => void playSample()}
          className={`${secondaryButton} self-start aria-disabled:cursor-not-allowed aria-disabled:opacity-60`}
        >
          {loading ? `Voice loading, ${progress}%` : preparing ? "Preparing sample" : "Play a sample"}
        </button>
        {sampled && mode === "basic" && engine !== "device" && <p className={hint}>The sample played in your device&apos;s voice, because OnBeat&apos;s own voice is not ready. It may not match this choice.</p>}
      </div>
    </div>
  );
}

export function VoiceScreen({ initial, name, voice, mode, progress, onSave, onCancel }: Omit<PickerProps, "value" | "onChange"> & { initial: VoiceChoice; onSave: (v: VoiceChoice) => void; onCancel: () => void }) {
  const [value, setValue] = useState(initial);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);
  return (
    <section aria-labelledby="voice-heading" className={`${screenCard} flex max-w-2xl flex-col gap-6`}>
      <div className="flex flex-col gap-2">
        <h2 id="voice-heading" ref={headingRef} tabIndex={-1} className="text-caption font-bold text-balance">
          Your voice
        </h2>
        <p className="text-body text-muted">Replies are spoken in this voice.</p>
      </div>
      <VoicePicker value={value} onChange={setValue} name={name} voice={voice} mode={mode} progress={progress} />
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className={primaryButton}
          onClick={() => {
            voice?.stop();
            onSave(value);
          }}
        >
          Save
        </button>
        <button
          type="button"
          className={secondaryButton}
          onClick={() => {
            voice?.stop();
            onCancel();
          }}
        >
          Cancel
        </button>
      </div>
    </section>
  );
}

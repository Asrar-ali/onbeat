"use client";

import { useEffect, useId, useState } from "react";
import { fetchWithSession } from "@/lib/session-client";
import { SCAN_LIT } from "./settings-sections";
import { elevenVoicePickerHint } from "./privacy-copy";
import {
  engineOf,
  withCustomVoice,
  type VoiceChoice,
} from "@/lib/voice/choices";

export interface ElevenVoiceInfo {
  id: string;
  name: string;
  category: string;
}

/** The operator's ElevenLabs voices from our own route; null when there are none to offer (no key, switched off, private mode, or an error). */
export async function loadElevenVoices(): Promise<ElevenVoiceInfo[] | null> {
  try {
    const res = await fetchWithSession("/api/voices");
    if (!res.ok) return null;
    const data = (await res.json()) as { voices?: ElevenVoiceInfo[] };
    return Array.isArray(data.voices) && data.voices.length > 0
      ? data.voices
      : null;
  } catch {
    return null;
  }
}

/** Anything but a premade voice is a voice made from a person (professional or instant clone) or generated: it gets the "real person" label and the consent line. */
const isCloned = (v: ElevenVoiceInfo) => v.category !== "premade";

function describe(v: ElevenVoiceInfo): string | null {
  return isCloned(v) ? "Made from a real person's voice" : null;
}

/**
 * Settings, Voice: pick a voice from the operator's ElevenLabs account for the open profile. It shows
 * nothing unless the server has a key and voices to offer, and not when the profile speaks with the device
 * or an on-device voice. "OnBeat voice" clears the choice. `load` is a seam for tests.
 */
export function ElevenLabsVoiceSettings({
  choice,
  onChange,
  load = loadElevenVoices,
  standIn = false,
}: {
  choice: VoiceChoice;
  onChange: (c: VoiceChoice) => void;
  load?: () => Promise<ElevenVoiceInfo[] | null>;
  /** The server speaks the OnBeat voice from ElevenLabs too, so the note says so. */
  standIn?: boolean;
}) {
  const [voices, setVoices] = useState<ElevenVoiceInfo[] | null>(null);
  const uid = useId();
  // The pick shows at once; saving the profile takes a moment, and the saved choice replaces it when it arrives.
  const [picked, setPicked] = useState<string | null>(null);
  const [seen, setSeen] = useState(choice.custom?.voiceId);
  if (seen !== choice.custom?.voiceId) {
    setSeen(choice.custom?.voiceId);
    setPicked(null);
  }
  const on = engineOf(choice) === "server";

  useEffect(() => {
    if (!on) return;
    let live = true;
    void load().then((list) => live && setVoices(list));
    return () => {
      live = false;
    };
  }, [on, load]);

  if (!on || !voices) return null;
  const chosen = picked ?? choice.custom?.voiceId ?? "";
  const anyCloned = voices.some(isCloned);
  const pick = (v: ElevenVoiceInfo | null) => (
    setPicked(v?.id ?? ""),
    onChange(
      withCustomVoice(
        choice,
        v ? { provider: "elevenlabs", voiceId: v.id, name: v.name } : null,
      ),
    )
  );

  return (
    <div
      role="radiogroup"
      aria-labelledby={`${uid}-legend`}
      aria-describedby={`${uid}-hint`}
      className="flex flex-col gap-1"
    >
      <p id={`${uid}-legend`} className="mb-1 text-label font-bold">
        Other voices
      </p>
      <label className={`flex min-h-12 cursor-pointer items-center gap-3 text-body ${SCAN_LIT}`}>
        <input
          type="radio"
          name={`${uid}-eleven`}
          checked={chosen === ""}
          onChange={() => pick(null)}
          className="size-6 shrink-0 accent-ink"
        />
        OnBeat voice
      </label>
      {voices.map((v) => (
        <label
          key={v.id}
          className={`flex min-h-12 cursor-pointer items-center gap-3 text-body ${SCAN_LIT}`}
        >
          <input
            type="radio"
            name={`${uid}-eleven`}
            checked={chosen === v.id}
            onChange={() => pick(v)}
            className="size-6 shrink-0 accent-ink"
          />
          <span className="flex min-w-0 flex-col">
            <span>{v.name}</span>
            {describe(v) && (
              <span className="text-note text-muted">{describe(v)}</span>
            )}
          </span>
        </label>
      ))}
      <p id={`${uid}-hint`} className="text-note text-muted">
        {elevenVoicePickerHint(standIn, anyCloned)}
      </p>
    </div>
  );
}

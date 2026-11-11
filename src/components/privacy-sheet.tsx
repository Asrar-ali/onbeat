"use client";

import { useState } from "react";
import type { EngineChoice } from "@/lib/voice/choices";
import { CLOUD_CAPTIONS_HINT, LEARNING_HINT, REPLIES_HINT, yourVoiceSheetHint } from "./privacy-copy";
import { Sheet } from "./sheet";
import { primaryButton } from "./ui";

export interface PrivacyChoices {
  cloudCaptions: boolean;
  learning: boolean;
}

interface Props extends PrivacyChoices {
  open: boolean;
  /** Where the voice is made; the sheet says whether it leaves the device. Default: the voice service. */
  voiceEngine?: EngineChoice;
  /** The voice is one from ElevenLabs. */
  elevenlabs?: boolean;
  /** The two choices, saved. Nothing has changed before this. */
  onConfirm: (choices: PrivacyChoices) => void;
  /** Closed without saving. */
  onClose: () => void;
}

/**
 * The first time Listen is pressed: what leaves the device, and the two choices that send words
 * elsewhere. They start as they are now (off for someone who never chose); nothing changes, and
 * nothing is heard, until Save and listen.
 */
export function PrivacySheet({ open, onClose, onConfirm, cloudCaptions, learning, voiceEngine, elevenlabs }: Props) {
  return (
    <Sheet open={open} onClose={onClose} title="Before you listen" closeLabel="Close privacy choices">
      {/* Mounted only while open, so it starts from the saved choices each time. */}
      <Choices cloudCaptions={cloudCaptions} learning={learning} voiceEngine={voiceEngine} elevenlabs={elevenlabs} onConfirm={onConfirm} />
    </Sheet>
  );
}

function Choices({ cloudCaptions, learning, voiceEngine, elevenlabs, onConfirm }: PrivacyChoices & Pick<Props, "onConfirm" | "voiceEngine" | "elevenlabs">) {
  const [captions, setCaptions] = useState(cloudCaptions);
  const [notes, setNotes] = useState(learning);
  return (
    <form
      className="mx-auto flex w-full max-w-[40rem] flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onConfirm({ cloudCaptions: captions, learning: notes });
      }}
    >
      <p className="text-body">Captions are made on this device. These two choices send words or sound to other services. Nothing changes until you save.</p>
      <div className="flex flex-col gap-1">
        <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
          <input
            type="checkbox"
            checked={captions}
            onChange={(e) => setCaptions(e.target.checked)}
            aria-describedby="sheet-cloud-captions-hint"
            className="size-6 shrink-0 accent-ink"
          />
          Clearer captions
        </label>
        <p id="sheet-cloud-captions-hint" className="text-label text-muted">
          {CLOUD_CAPTIONS_HINT}
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
          <input
            type="checkbox"
            checked={notes}
            onChange={(e) => setNotes(e.target.checked)}
            aria-describedby="sheet-learning-hint"
            className="size-6 shrink-0 accent-ink"
          />
          Suggest notes from my conversations
        </label>
        <p id="sheet-learning-hint" className="text-label text-muted">
          {LEARNING_HINT}
        </p>
      </div>
      <p className="text-label text-muted">{REPLIES_HINT}</p>
      <p className="text-label text-muted">{yourVoiceSheetHint(voiceEngine, elevenlabs)}</p>
      <button type="submit" className={primaryButton}>
        Save and listen
      </button>
    </form>
  );
}

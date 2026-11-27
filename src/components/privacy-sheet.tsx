"use client";

import { useState } from "react";
import type { EngineChoice } from "@/lib/voice/choices";
import { cloudCaptionsHint, cloudCaptionsShort, LEARNING_HINT, LEARNING_SHORT, REPLIES_HINT, REPLIES_SHORT, yourVoiceSheetHint, type CaptionServiceName, type ServerVoiceMaker } from "./privacy-copy";
import { Sheet } from "./sheet";
import { primaryButton, secondaryButton } from "./ui";

export interface PrivacyChoices {
  cloudCaptions: boolean;
  learning: boolean;
}

interface Props extends PrivacyChoices {
  open: boolean;
  /** Where the voice is made; the sheet says whether it leaves the device. Default: the voice service. */
  voiceEngine?: EngineChoice;
  /** Who makes the audio: true, the ElevenLabs voice picked; "stand-in", a stock ElevenLabs voice speaking the OnBeat voice. */
  elevenlabs?: ServerVoiceMaker;
  /** The caption service the server uses, when known; otherwise the sheet says "a caption service". */
  captionService?: CaptionServiceName;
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
export function PrivacySheet({ open, onClose, onConfirm, cloudCaptions, learning, voiceEngine, elevenlabs, captionService = null }: Props) {
  return (
    <Sheet open={open} onClose={onClose} title="Before you listen" closeLabel="Close privacy choices">
      {/* Mounted only while open, so it starts from the saved choices each time. */}
      <Choices cloudCaptions={cloudCaptions} learning={learning} voiceEngine={voiceEngine} elevenlabs={elevenlabs} captionService={captionService} onConfirm={onConfirm} />
    </Sheet>
  );
}

function Choices({ cloudCaptions, learning, voiceEngine, elevenlabs, captionService = null, onConfirm }: PrivacyChoices & Pick<Props, "onConfirm" | "voiceEngine" | "elevenlabs" | "captionService">) {
  // A trial deployment (NEXT_PUBLIC_TRIAL_DEFAULTS=1, testers told by the team beforehand) starts with both ticked so
  // they meet the fullest version; the sheet still explains each one and either can be unticked before continuing.
  const trial = process.env.NEXT_PUBLIC_TRIAL_DEFAULTS === "1";
  const [captions, setCaptions] = useState(cloudCaptions || trial);
  const [notes, setNotes] = useState(learning || trial);
  return (
    <form
      className="mx-auto flex w-full max-w-[40rem] flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onConfirm({ cloudCaptions: captions, learning: notes });
      }}
    >
      <p className="text-body">Captions are made on this device. These two choices send words or sound to other services. Nothing changes until you save. The X closes this without listening.</p>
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
          {cloudCaptionsShort(captionService)}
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
          {LEARNING_SHORT}
        </p>
      </div>
      <p className="text-label text-muted">{REPLIES_SHORT}</p>
      <p className="text-label text-muted">{yourVoiceSheetHint(voiceEngine, elevenlabs)}</p>
      <details className="text-label">
        <summary className="flex min-h-12 cursor-pointer items-center font-bold underline underline-offset-4">More detail</summary>
        <div className="flex flex-col gap-3 pb-2 text-muted">
          <p>{cloudCaptionsHint(captionService)}</p>
          <p>{LEARNING_HINT}</p>
          <p>{REPLIES_HINT}</p>
        </div>
      </details>
      {/* Pinned to the bottom of the sheet, so the way forward is always in view however far the text is scrolled. */}
      <div className="sticky bottom-0 -mx-5 -mb-5 flex flex-col gap-2 border-t-2 border-edge bg-surface px-5 pb-5 pt-3">
        <button type="submit" className={primaryButton}>
          Save and listen
        </button>
        <button type="button" onClick={() => onConfirm({ cloudCaptions: false, learning: false })} className={secondaryButton}>
          Listen without these
        </button>
      </div>
    </form>
  );
}

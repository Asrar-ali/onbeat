"use client";

import { CloudArrowUp, Microphone, MicrophoneSlash } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import type { Hearing, HearingStatus } from "@/lib/hearing/engine";
import { cloudCaptionsLabel, type CaptionServiceName } from "./privacy-copy";

const TEXT: Record<HearingStatus, string> = {
  off: "Turn this on to see their words as captions. The first time, it downloads speech recognition to this device.",
  loading: "Getting speech recognition ready…",
  listening: "Listening. Their words appear in the conversation.",
  denied: "Microphone is off. You can still type replies. Turn it on in your browser's site settings.",
  unavailable: "This browser can't use the microphone here. You can still type what they said.",
  error: "Speech recognition couldn't load or stopped working. Check your connection, then press Listen to try again.",
  interrupted: "The microphone stopped. Check that it's connected, then press Listen to try again.",
};

interface Props {
  hearing: Hearing | null;
  status: HearingStatus;
  progress: number;
  /** Clearer captions are on: each finished line is sent to a caption service, and the control names it while listening. */
  cloudCaptions?: boolean;
  /** Which service, when the server has said; otherwise "a caption service". */
  captionService?: CaptionServiceName;
  onToggle: () => void;
}

/** States where the sentence tells the user what went wrong and what to do; only these show on screen. */
const PROBLEMS = new Set<HearingStatus>(["denied", "unavailable", "error", "interrupted"]);

export function ListenControl({ hearing, status, progress, cloudCaptions = false, captionService = null, onToggle }: Props) {
  const on = status === "listening" || status === "loading";
  return (
    <div className="relative flex flex-wrap items-center gap-2">
      <button
        type="button"
        aria-pressed={on}
        onClick={onToggle}
        className={`inline-flex min-h-12 items-center gap-2 rounded-control border-2 px-3 text-label sm:px-5 sm:text-body font-bold transition-[border-color,background-color] duration-150 ${
          status === "listening" ? "border-transparent bg-cue text-on-cue" : "border-edge-strong bg-raised text-ink shadow-lift hover:border-ink"
        }`}
      >
        {on ? <Microphone aria-hidden="true" size={22} weight="bold" /> : <MicrophoneSlash aria-hidden="true" size={22} />}
        Listen
        {/* Hidden from screen readers: the percentage would be read out on every change, and the name stays "Listen". */}
        {status === "loading" && (
          <span aria-hidden="true" className="tabular-nums font-medium text-muted">
            {Math.max(0, Math.min(100, progress))}%
          </span>
        )}
        {status === "listening" && <LevelMeter hearing={hearing} />}
      </button>
      {status === "listening" && cloudCaptions && (
        // Always on screen while it is true: audio is leaving the device. It is read out once, by the screen.
        <span className="inline-flex min-h-11 items-center gap-1.5 rounded-control border-2 border-ink bg-raised px-3 text-label font-bold">
          <CloudArrowUp aria-hidden="true" size={20} weight="bold" />
          {cloudCaptionsLabel(captionService)}
        </span>
      )}
      {/* Always read out; on screen only when something went wrong. */}
      <p
        className={
          PROBLEMS.has(status)
            ? "absolute top-full right-0 z-10 gutter:right-auto gutter:left-0 mt-2 w-max max-w-[min(22rem,calc(100vw-2rem))] rounded-card border-2 border-edge-strong bg-surface p-3 text-note shadow-tray"
            : "sr-only"
        }
      >
        <span role="status">{TEXT[status]}</span>
      </p>
    </div>
  );
}

/** How loud the microphone is right now. Subscribes itself so level updates don't re-render the screen. */
function LevelMeter({ hearing }: { hearing: Hearing | null }) {
  const [level, setLevel] = useState(0);
  useEffect(() => (hearing ? hearing.on("level", setLevel) : undefined), [hearing]);
  return (
    <span aria-hidden="true" className="block h-3 w-12 overflow-hidden rounded-full border-2 border-on-cue/50">
      <span className="block h-full bg-on-cue transition-[width] duration-100" style={{ width: `${Math.round(level * 100)}%` }} />
    </span>
  );
}

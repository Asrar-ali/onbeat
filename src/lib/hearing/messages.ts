export type HearingWorkerRequest =
  | { type: "load"; model: string }
  | { type: "audio"; samples: Float32Array }
  | { type: "reset" };

export type HearingWorkerMessage =
  | { type: "progress"; value: number }
  | { type: "ready" }
  | { type: "error"; message: string }
  | { type: "speechStart" }
  /** Transcript of the partner's words so far; `ms` is how long transcription took. `pause`: read at a short silence, which may be the end of the turn. */
  | { type: "partial"; text: string; ms: number; pause?: boolean }
  /**
   * The partner paused long enough to end the turn. `endedAt` is when their last word ended (ms since epoch). Text may be empty.
   * `audio` is the turn at 16 kHz, for cloud captions.
   */
  | { type: "turnEnd"; text: string; endedAt: number; ms: number; audio?: Float32Array; detectedAt?: number };

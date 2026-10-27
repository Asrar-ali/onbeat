import type { ChoiceMode, MetricEvent } from "./events";

export const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface MetricsSummary {
  /** Partner turn end to audio start, per turn, in ms. Null with no samples. */
  medianTimeToSpeakMs: number | null;
  timeToSpeakSamples: number;
  /** Picked lines whose audio started. */
  spokenLines: number;
  /** Replies picked, including ones changed for another before anything was said. */
  selections: number;
  selectionsPerLine: number | null;
  /** Of the spoken lines, how each was made. Null with none. */
  share: Record<ChoiceMode, number> | null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return Math.round(sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Walks the last seven days in order. A line counts as spoken when a picked reply is followed by the
 * audio starting; a floor line's audio doesn't. Each partner turn gives one time: the first spoken
 * line after it, measured from when they stopped.
 */
export function summarize(events: readonly MetricEvent[], now: number): MetricsSummary {
  const since = now - WINDOW_MS;
  let turnEnd: number | null = null;
  let turnAnswered = false;
  let pending: { mode: ChoiceMode } | "floor" | null = null;
  let selections = 0;
  let spokenLines = 0;
  const times: number[] = [];
  const modes: Record<ChoiceMode, number> = { typed: 0, edited: 0, accepted: 0 };

  for (const e of events) {
    if (e.at < since || e.at > now) continue;
    switch (e.type) {
      case "partner_turn_end":
        turnEnd = e.at;
        turnAnswered = false;
        break;
      case "reply_chosen":
        selections++;
        pending = { mode: e.mode };
        break;
      case "floor_used":
        pending = "floor";
        break;
      case "audio_start":
        if (pending && pending !== "floor") {
          spokenLines++;
          modes[pending.mode]++;
          if (turnEnd !== null && !turnAnswered && e.at >= turnEnd) {
            times.push(e.at - turnEnd);
            turnAnswered = true;
          }
        }
        pending = null;
        break;
    }
  }

  return {
    medianTimeToSpeakMs: median(times),
    timeToSpeakSamples: times.length,
    spokenLines,
    selections,
    selectionsPerLine: spokenLines ? selections / spokenLines : null,
    share: spokenLines ? { typed: modes.typed / spokenLines, edited: modes.edited / spokenLines, accepted: modes.accepted / spokenLines } : null,
  };
}

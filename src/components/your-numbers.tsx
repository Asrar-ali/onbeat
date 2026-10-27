"use client";

import type { MetricsSummary } from "@/lib/metrics/derive";
import { ResponseGap } from "./response-gap";
import { secondaryButton } from "./ui";

export const METRICS_HINT =
  "Off until you turn it on. It keeps only when things happened and how long they took, never what was said or typed. It stays on this device.";

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const percent = (share: number) => `${Math.round(share * 100)}%`;
const turns = (n: number) => `${n} ${n === 1 ? "turn" : "turns"}`;

interface Props {
  on: boolean;
  onToggle: (on: boolean) => void;
  stats: MetricsSummary | null;
  /** Response gaps the reply timer has kept: how long replies took to appear after the other person stopped. */
  gaps: number[];
  onClear: () => void;
}

/** The user's own timing numbers, from the on-device log, for the last 7 days. */
export function YourNumbers({ on, onToggle, stats, gaps, onClear }: Props) {
  const hasStats = stats !== null && (stats.spokenLines > 0 || stats.timeToSpeakSamples > 0);
  const hasAnything = hasStats || gaps.length > 0;
  return (
    <section aria-labelledby="your-numbers-heading" className="flex flex-col gap-2">
      <h2 id="your-numbers-heading" className="text-label font-bold">
        Your numbers
      </h2>
      <div className="flex flex-col gap-1">
        <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
          <input
            type="checkbox"
            checked={on}
            onChange={(e) => onToggle(e.target.checked)}
            aria-describedby="metrics-hint"
            className="size-6 shrink-0 accent-ink"
          />
          Keep my timing stats
        </label>
        <p id="metrics-hint" className="text-label text-muted">
          {METRICS_HINT}
        </p>
      </div>
      {!hasAnything && !on && <p className="text-label text-muted">Turn on timing stats to see how quickly you speak.</p>}
      {!hasAnything && on && <p className="text-label text-muted">Nothing yet. Numbers appear after a few turns.</p>}
      {hasStats && (
        <>
          <p className="text-label text-muted">The last 7 days.</p>
          <dl className="flex flex-col gap-2 text-label tabular-nums">
            <div>
              <dt className="font-bold">Time to speak</dt>
              <dd>
                {stats.medianTimeToSpeakMs === null
                  ? "Not enough turns yet"
                  : `${seconds(stats.medianTimeToSpeakMs)} median, over ${turns(stats.timeToSpeakSamples)}`}
              </dd>
            </div>
            <div>
              <dt className="font-bold">Picks per line</dt>
              <dd>{stats.selectionsPerLine === null ? "None yet" : stats.selectionsPerLine.toFixed(1)}</dd>
            </div>
            {stats.share && (
              <div>
                <dt className="font-bold">How lines are made</dt>
                <dd>{`${percent(stats.share.accepted)} accepted, ${percent(stats.share.edited)} edited, ${percent(stats.share.typed)} typed`}</dd>
              </div>
            )}
          </dl>
        </>
      )}
      {hasAnything && <ResponseGap gaps={gaps} />}
      {(on || hasAnything) && (
        <button type="button" onClick={onClear} className={`${secondaryButton} self-start`}>
          Delete my stats
        </button>
      )}
    </section>
  );
}

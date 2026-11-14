import type { SuggestStatus } from "@/lib/conversation/reducer";

const LABELS: Record<SuggestStatus, string> = {
  idle: "Replies appear here",
  thinking: "Thinking about replies…",
  ready: "Replies ready",
  paused: "Suggestions paused",
};

/** On phones: short enough, in a fixed width, that the quick reactions fit beside it and never jump rows when it changes. */
const SHORT_LABELS: Record<SuggestStatus, string> = {
  idle: "Waiting",
  thinking: "Thinking…",
  ready: "Ready",
  paused: "Paused",
};

/** The cue light: lit amber with an ink border when replies are ready. */
export function CueLight({ status }: { status: SuggestStatus }) {
  const on = status === "ready";
  return (
    <span className="flex items-center gap-2">
      <span
        aria-hidden="true"
        className={`inline-block size-6 rounded-full border-2 transition-[background-color,border-color,box-shadow] duration-150 ${
          on ? "border-ink bg-cue shadow-[0_0_0_6px_color-mix(in_srgb,var(--cue)_25%,transparent)]" : "border-muted bg-transparent"
        } ${status === "thinking" ? "pulse-slow" : ""}`}
      />
      {/* The pill always has its 1 px border (clear until ready), so the row is the same height in every state; ready is ink on the card with an ink edge, readable in dark too. */}
      <span className={`rounded-full border px-3 text-label max-sm:hidden group-data-[more-below]/tray:sr-only ${on ? "border-ink bg-raised font-bold text-ink" : "border-transparent text-muted"}`}>{LABELS[status]}</span>
      <span className={`inline-block min-w-[4.5rem] rounded-full border px-2 text-label sm:hidden group-data-[more-below]/tray:sr-only ${on ? "border-ink bg-raised font-bold text-ink" : "border-transparent text-muted"}`}>{SHORT_LABELS[status]}</span>
    </span>
  );
}

import type { LedgerEvent } from "./events";
import type { LedgerEntry } from "./ledger";

/** A quiet stretch this long ends a session. */
export const SESSION_GAP_MS = 30 * 60_000;

/**
 * One session in numbers, for a clinician. Built only from times, kinds and counts: it never holds
 * or reads the words of any line, even when "keep my words" is on.
 */
export interface SessionSummary {
  startedAt: number;
  endedAt: number;
  durationMs: number;
  linesSpoken: number;
  /** How the lines were made: a reply on screen, typed, a floor line or quick phrase, key words, a script. */
  how: { reply: number; typed: number; quick: number; words: number; script: number };
  aiDraftedLines: number;
  /** Median time from the partner's line to the person's spoken reply; null when no line has one. */
  medianReplyMs: number | null;
  replySamples: number;
  stops: number;
  asksApproved: number;
  asksDeclined: number;
}

const HOW_KEY = { picked: "reply", typed: "typed", quick: "quick", keywords: "words", script: "script" } as const;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

type Item = { at: number; entry?: LedgerEntry; event?: LedgerEvent };

/** Sessions, newest first. Time spent off the record was never written down, so it is not here. */
export function summarizeSessions(entries: readonly LedgerEntry[], events: readonly LedgerEvent[]): SessionSummary[] {
  const items: Item[] = [...entries.map((entry) => ({ at: entry.at, entry })), ...events.map((event) => ({ at: event.at, event }))].sort((a, b) => a.at - b.at);
  const groups: Item[][] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && item.at - last[last.length - 1].at <= SESSION_GAP_MS) last.push(item);
    else groups.push([item]);
  }
  return groups.map(summarize).reverse();
}

function summarize(group: Item[]): SessionSummary {
  const how = { reply: 0, typed: 0, quick: 0, words: 0, script: 0 };
  const replies: number[] = [];
  let linesSpoken = 0;
  let aiDraftedLines = 0;
  let stops = 0;
  let asksApproved = 0;
  let asksDeclined = 0;
  for (const { entry, event } of group) {
    if (event) {
      if (event.event === "stopped") stops++;
      else asksDeclined++;
    } else if (entry?.kind === "action") asksApproved++;
    else if (entry) {
      linesSpoken++;
      if (entry.aiDrafted) aiDraftedLines++;
      if (entry.how in HOW_KEY) how[HOW_KEY[entry.how as keyof typeof HOW_KEY]]++;
      if (entry.replyMs !== undefined) replies.push(entry.replyMs);
    }
  }
  const startedAt = group[0].at;
  const endedAt = group[group.length - 1].at;
  return { startedAt, endedAt, durationMs: endedAt - startedAt, linesSpoken, how, aiDraftedLines, medianReplyMs: median(replies), replySamples: replies.length, stops, asksApproved, asksDeclined };
}

const cell = (v: string | number) => {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const HEADINGS = [
  "Date",
  "Start time",
  "Length (minutes)",
  "Lines spoken",
  "Said from a reply on screen",
  "Typed",
  "Quick phrases",
  "Built from key words",
  "Said from a script",
  "Lines OnBeat drafted",
  "Median time from when their speech was heard to your reply (seconds)",
  "Times Stop was pressed",
  "Asks approved",
  "Asks declined",
  "Input method",
];

/** The sessions as a spreadsheet file (CSV). Times are in the device's own time zone. */
export function sessionsCsv(list: readonly SessionSummary[], inputMethod: string): string {
  const rows = list.map((s) => {
    const d = new Date(s.startedAt);
    const pad = (n: number) => String(n).padStart(2, "0");
    return [
      `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      `${pad(d.getHours())}:${pad(d.getMinutes())}`,
      (s.durationMs / 60_000).toFixed(1),
      s.linesSpoken,
      s.how.reply,
      s.how.typed,
      s.how.quick,
      s.how.words,
      s.how.script,
      s.aiDraftedLines,
      s.medianReplyMs === null ? "" : (s.medianReplyMs / 1000).toFixed(1),
      s.stops,
      s.asksApproved,
      s.asksDeclined,
      inputMethod,
    ];
  });
  return [HEADINGS, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

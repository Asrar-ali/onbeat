"use client";

import { useEffect, useRef, useState } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { ScanRegion } from "@/harness/input/selectable";
import { readLedgerEvents } from "@/harness/ledger/events";
import { readLedger } from "@/harness/ledger/ledger";
import { sessionsCsv, summarizeSessions, type SessionSummary } from "@/harness/ledger/summary";
import type { KeyValue } from "@/lib/profiles/kv";
import { hint, primaryButton, screenCard, secondaryButton } from "../ui";
import { durationText, INPUT_NAME, replyText } from "./format";

/** Set on <html> while the summary is on screen, so printing shows only the summary (see globals.css). */
export const PRINTING_SUMMARY_CLASS = "printing-summary";

const when = (at: number) => new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

function saveFile(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

interface Props {
  profileId: string;
  kv?: KeyValue;
  onDone: () => void;
  /** Whose numbers these are, printed at the top of the page. */
  profileName?: string;
  announce?: (text: string) => void;
}

/**
 * A summary of each session for a clinician: when, how long, how many lines and how they were made,
 * how quickly replies came, and how often Stop was pressed. Numbers only, never the words, even with
 * "keep my words" on. Time off the record is not in it. Print it or save it as a spreadsheet.
 */
export function SessionSummaryView(props: Props) {
  return (
    <ScanRegion group="composer">
      <SummaryBody {...props} />
    </ScanRegion>
  );
}

function SummaryBody({ profileId, kv, onDone, profileName, announce }: Props) {
  const { adaptation, profile } = useCapacity();
  const size = { minHeight: Math.max(48, adaptation.targetPx) };
  const [sessions, setSessions] = useState<SessionSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState(0);
  const [saved, setSaved] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** What had the focus when the summary opened (its menu entry or button), so Done can give it back. */
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const was = document.activeElement;
    opener.current = was instanceof HTMLElement && was !== document.body ? was : null;
    headingRef.current?.focus();
    let live = true;
    void Promise.all([readLedger(profileId, kv), readLedgerEvents(profileId, kv)])
      .then(([entries, events]) => live && setSessions(summarizeSessions(entries, events)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [profileId, kv]);

  // While this is open the page prints only the summary.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add(PRINTING_SUMMARY_CLASS);
    return () => root.classList.remove(PRINTING_SUMMARY_CLASS);
  }, []);

  const inputName = INPUT_NAME[profile.input];
  const list = sessions ?? [];
  const s = list[Math.min(picked, list.length - 1)];

  const csv = () => {
    try {
      saveFile(`onbeat-sessions-${new Date().toISOString().slice(0, 10)}.csv`, sessionsCsv(list, inputName));
      announce?.("Saved the sessions as a spreadsheet file.");
      setSaved("Saved the sessions as a spreadsheet file.");
    } catch {
      announce?.("Couldn't save the file. Try again.");
      setSaved("Couldn’t save the file. Try again.");
    }
  };

  const done = () => {
    onDone();
    // The summary goes away: focus goes back to where the person was, or else to the menu button.
    requestAnimationFrame(() => {
      const back = opener.current?.isConnected ? opener.current : document.querySelector<HTMLElement>("[data-scan-menu-button]");
      back?.focus();
    });
  };

  const rows: [string, string][] = s
    ? [
        ["Date and time", when(s.startedAt)],
        ["Length of session", durationText(s.durationMs)],
        ["Lines spoken", String(s.linesSpoken)],
        ["Said from a reply on screen", String(s.how.reply)],
        ["Typed", String(s.how.typed)],
        ["Quick phrases", String(s.how.quick)],
        ["Built from key words", String(s.how.words)],
        ["Said from a script", String(s.how.script)],
        ["Lines OnBeat drafted", String(s.aiDraftedLines)],
        ["Typical time to reply", s.medianReplyMs === null ? "Not measured" : `${replyText(s.medianReplyMs)} (${s.replySamples} ${s.replySamples === 1 ? "reply" : "replies"})`],
        ["Times Stop was pressed", String(s.stops)],
        ["Asks to OnBeat approved", String(s.asksApproved)],
        ["Asks to OnBeat declined", String(s.asksDeclined)],
        ["Input method (current setting)", inputName],
      ]
    : [];

  return (
    <section aria-labelledby="summary-heading" className={`${screenCard} flex max-w-3xl flex-col gap-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <h2 id="summary-heading" ref={headingRef} tabIndex={-1} className="text-caption font-bold text-balance">
          Session summary
        </h2>
        <button type="button" className={secondaryButton} style={size} onClick={done}>
          Done
        </button>
      </div>
      <p className="max-w-[60ch] text-body print:hidden">Numbers about each time you used OnBeat, to share with a therapist or doctor. It has no words from your conversations.</p>

      {failed ? (
        <p role="status" className="text-body font-bold">
          Couldn&apos;t read your sessions.
        </p>
      ) : sessions === null ? (
        <p role="status" className="text-body text-muted">
          Loading…
        </p>
      ) : !s ? (
        <p className="text-body text-muted">No sessions yet. Time off the record is never counted.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-3 print:hidden">
            <button type="button" className={primaryButton} style={size} onClick={() => window.print()}>
              Print or save as PDF
            </button>
            <button type="button" className={secondaryButton} style={size} onClick={csv}>
              Download CSV
            </button>
          </div>
          <p role="status" className="text-body font-bold empty:hidden print:hidden">
            {saved}
          </p>
          {list.length > 1 && (
            <div className="flex flex-col gap-2 print:hidden">
              <label htmlFor="session-pick" className="text-label font-bold">
                Session
              </label>
              <select
                id="session-pick"
                value={Math.min(picked, list.length - 1)}
                onChange={(e) => setPicked(Number(e.target.value))}
                style={size}
                className="w-full rounded-control border-2 border-muted bg-raised px-4 text-body text-ink"
              >
                {list.map((x, i) => (
                  <option key={x.startedAt} value={i}>
                    {when(x.startedAt)}, {x.linesSpoken} {x.linesSpoken === 1 ? "line" : "lines"}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div id="session-summary-print" className="flex flex-col gap-3 rounded-control border-2 border-edge bg-raised p-5 text-ink">
            <h3 className="text-reply font-bold">OnBeat session summary</h3>
            <p className="text-label [font-family:system-ui,sans-serif]">
              {profileName ? `${profileName}. ` : ""}Printed on {new Date().toLocaleDateString([], { dateStyle: "long" })}.
            </p>
            <dl className="flex flex-col">
              {rows.map(([k, v]) => (
                <div key={k} className="flex flex-row items-baseline justify-between gap-4 border-b border-edge py-2">
                  <dt className="min-w-0 flex-1 text-label font-bold">{k}</dt>
                  <dd className="max-w-[60%] text-right text-body [font-family:system-ui,sans-serif]">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="text-label text-muted">Made on this device. It has times and counts only, no words. Time off the record is not included.</p>
          </div>
          <p className={`${hint} print:hidden`}>The spreadsheet file has a row for every session, not only this one.</p>
        </>
      )}
    </section>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { ScanRegion } from "@/harness/input/selectable";
import { exportLedger, keepMyWords, readLedger, setKeepMyWords, type LedgerEntry } from "@/harness/ledger/ledger";
import type { KeyValue } from "@/lib/profiles/kv";
import { hint, primaryButton, screenCard, secondaryButton } from "../ui";

const HOW: Record<LedgerEntry["how"], string> = {
  typed: "You typed it",
  picked: "You picked it",
  keywords: "You built it from key words",
  script: "You said it from a script",
  "agent-approved": "OnBeat drafted it and you said yes",
  quick: "A quick phrase",
};

const when = (at: number) => new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

/** Saves the record as a file the person keeps or hands over. */
function saveFile(name: string, json: string): void {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Your record: what you said and what you let OnBeat do, with how each was made and whether OnBeat
 * drafted it. It stays on this device unless you export it.
 */
export function LedgerView(props: Props) {
  return (
    <ScanRegion group="composer">
      <RecordBody {...props} />
    </ScanRegion>
  );
}

interface Props {
  profileId: string;
  kv?: KeyValue;
  onDone: () => void;
  announce?: (text: string) => void;
}

function RecordBody({ profileId, kv, onDone, announce }: Props) {
  const { adaptation } = useCapacity();
  const size = { minHeight: adaptation.targetPx };
  const [entries, setEntries] = useState<LedgerEntry[] | null>(null);
  const [keep, setKeep] = useState(false);
  const [failed, setFailed] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
    let live = true;
    void Promise.all([readLedger(profileId, kv), keepMyWords(profileId, kv)])
      .then(([list, on]) => {
        if (!live) return;
        setEntries(list);
        setKeep(on);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [profileId, kv]);

  const exportNow = async () => {
    try {
      saveFile(`onbeat-record-${new Date().toISOString().slice(0, 10)}.json`, await exportLedger(profileId, kv));
      announce?.("Saved your record.");
    } catch {
      announce?.("Couldn't save your record. Try again.");
    }
  };

  const toggleKeep = async (on: boolean) => {
    setKeep(on);
    try {
      await setKeepMyWords(profileId, on, kv);
      announce?.(on ? "Your words will be kept in the record." : "Your words won't be kept in the record.");
    } catch {
      setKeep(!on);
      announce?.("Couldn't change that. Try again.");
    }
  };

  const list = entries ?? [];
  return (
    <section aria-labelledby="record-heading" className={`${screenCard} flex max-w-3xl flex-col gap-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="record-heading" ref={headingRef} tabIndex={-1} className="text-caption font-bold text-balance">
          Your record
        </h2>
        <button type="button" className={secondaryButton} style={size} onClick={onDone}>
          Done
        </button>
      </div>
      <p className="max-w-[60ch] text-body">This is a list of what you said and what you let OnBeat do. It stays on this device unless you save it.</p>

      <div className="flex flex-col gap-1">
        <label style={size} className="flex min-h-12 items-center gap-3 text-body font-bold">
          <input type="checkbox" style={{ width: Math.max(24, adaptation.targetPx / 2), height: Math.max(24, adaptation.targetPx / 2) }} checked={keep} onChange={(e) => void toggleKeep(e.target.checked)} />
          Keep my words in the record
        </label>
        <p className={hint}>Off: the record keeps a code for each line, not the words.</p>
      </div>

      {failed ? (
        <p role="status" className="text-body font-bold">
          Couldn&apos;t read your record.
        </p>
      ) : entries === null ? null : list.length === 0 ? (
        <p className="text-body text-muted">Nothing here yet.</p>
      ) : (
        <ol aria-label="Your record" className="flex flex-col gap-3">
          {[...list].reverse().map((e, i) => (
            <li key={`${e.at}-${i}`} className="flex flex-col gap-1 rounded-control border-2 border-edge bg-raised px-4 py-3">
              <p className="text-body font-bold">
                {e.kind === "spoken" ? "You spoke" : `You approved: ${e.tool ?? "an action"}`}
              </p>
              <p className="text-label text-muted">
                {when(e.at)}. {HOW[e.how]}. {e.aiDrafted ? "OnBeat drafted the words." : "You wrote the words."}
              </p>
              {e.text && <p className="text-body break-words">{e.text}</p>}
            </li>
          ))}
        </ol>
      )}

      <div>
        <button type="button" className={primaryButton} style={size} onClick={() => void exportNow()}>
          Export my record
        </button>
      </div>
    </section>
  );
}

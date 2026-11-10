"use client";

import { useEffect, useState } from "react";
import type { AbilityProfile } from "@/harness/ability/types";
import { Selectable } from "@/harness/input/selectable";
import { collectStudyExport, type StudyExport as StudyFile } from "@/harness/research/export";
import type { KeyValue } from "@/lib/profiles/kv";
import { STUDY_FILE_STAYS } from "@/harness/research/study-copy";
import { hint, secondaryButton } from "../ui";

interface Props {
  profileId: string | null;
  kv?: KeyValue;
  ability: AbilityProfile;
  /** Hands the file to the person. Default: a download. */
  save?: (name: string, json: string) => void;
}

/** Saves the file as a download the person keeps. Nothing is uploaded. */
function downloadFile(name: string, json: string): void {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The study file: what it holds, counted, and a button to save it. The person (or someone helping them)
 * chooses whether to share it. OnBeat never sends it.
 */
export function StudyExport({ profileId, kv, ability, save = downloadFile }: Props) {
  const [file, setFile] = useState<StudyFile | null>(null);
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    collectStudyExport({ profileId, kv, ability })
      .then((f) => live && setFile(f))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [profileId, kv, ability]);

  async function onSave() {
    setSaved(false);
    try {
      const fresh = await collectStudyExport({ profileId, kv, ability });
      save(`onbeat-study-${fresh.study.code}-${new Date(fresh.exportedAt).toISOString().slice(0, 10)}.json`, JSON.stringify(fresh, null, 2));
      setFile(fresh);
      setSaved(true);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-label font-bold">Your study file</h3>
      {file && (
        <ul className="list-disc pl-6 text-label">
          <li>{count(file.events.length, "time record", "time records")}</li>
          <li>{count(file.capacityChanges.length, "screen change", "screen changes")}</li>
          <li>{count(file.ledger.length, "thing you said", "things you said")}, no words</li>
          <li>The choices you made about how you use OnBeat</li>
        </ul>
      )}
      <p className={hint}>It never has what you said or typed. {STUDY_FILE_STAYS} You choose if you share the file.</p>
      <Selectable group="top" order={20} onSelect={() => void onSave()} disabled={!file} className={`${secondaryButton} self-start`}>
        Save study file
      </Selectable>
      {saved && (
        <p role="status" className="text-label font-bold">
          Saved. Nothing was sent.
        </p>
      )}
      {failed && (
        <p role="alert" className="text-label font-bold">
          Could not make the file. Try again.
        </p>
      )}
    </div>
  );
}

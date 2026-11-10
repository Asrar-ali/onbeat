"use client";

import { useState, useSyncExternalStore } from "react";
import type { AbilityProfile } from "@/harness/ability/types";
import { Selectable } from "@/harness/input/selectable";
import { joinStudy, leaveStudy } from "@/harness/research/membership";
import { getStudy, subscribeStudy } from "@/harness/research/study";
import { getStudyConfig, type StudyConfig } from "@/harness/research/study-config";
import type { KeyValue } from "@/lib/profiles/kv";
import { hint, primaryButton, secondaryButton } from "../ui";
import { JoinStudy } from "./join-study";
import { StudyExport } from "./study-export";

interface Props {
  profileId: string | null;
  kv?: KeyValue;
  ability: AbilityProfile;
  /** Hands the study file to the person. Default: a download. */
  saveFile?: (name: string, json: string) => void;
  /** The study's contact and REB number. Default: from the build's environment. Without them a study cannot be joined. */
  config?: StudyConfig | null;
}

const when = (at: number) => new Date(at).toLocaleDateString([], { dateStyle: "medium" });

/**
 * Settings, Research study: join with a code, save the study file, leave. It sits inside the Settings
 * panel and not in a second panel on top of it, so a switch can reach all of it.
 */
export function ResearchSection({ profileId, kv, ability, saveFile, config = getStudyConfig() }: Props) {
  const study = useSyncExternalStore(subscribeStudy, getStudy, () => null);
  const [step, setStep] = useState<"idle" | "joining" | "leaving">("idle");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function leave(deleteStats: boolean) {
    setBusy(true);
    setProblem(null);
    try {
      await leaveStudy({ deleteStats });
      setStep("idle");
    } catch {
      // Still in the study, still on the same question, so the person can try again.
      setProblem(deleteStats ? "Couldn't delete your stats. Try again." : "Couldn't leave the study. Try again.");
    } finally {
      setBusy(false);
    }
  }

  // No study to join until the lab has given a contact and an ethics number. Someone already in a study can still save and leave.
  if (!study && !config) return null;

  return (
    <section aria-labelledby="research-heading" className="flex flex-col gap-3">
      <h2 id="research-heading" tabIndex={-1} className="text-label font-bold outline-none">
        Research study
      </h2>
      {!study && step !== "joining" && (
        <>
          <p className={hint}>Join a study if a research team gave you a code. You read about it first, and you can stop at any time.</p>
          <Selectable group="top" order={10} onSelect={() => setStep("joining")} className={`${secondaryButton} self-start`}>
            Join a study
          </Selectable>
        </>
      )}
      {!study && step === "joining" && config && (
        <JoinStudy
          config={config}
          onJoin={(code) => {
            joinStudy(code, Date.now(), config);
            setStep("idle");
          }}
          onCancel={() => setStep("idle")}
        />
      )}
      {study && (
        <>
          <p className="text-body">
            You are in the study <span className="font-bold">{study.code}</span>. You joined on {when(study.joinedAt)}.
          </p>
          <StudyExport profileId={profileId} kv={kv} ability={ability} save={saveFile} />
          {step !== "leaving" ? (
            <Selectable group="top" order={30} onSelect={() => {
                setProblem(null);
                setStep("leaving");
              }} className={`${secondaryButton} self-start`}>
              Leave the study
            </Selectable>
          ) : (
            <div role="group" aria-label="Leave the study?" className="flex flex-col gap-3 border-l-4 border-edge pl-3">
              <p className="text-body font-bold">Leave the study?</p>
              <p className="text-body">Your study code is removed. Nothing new is added to the study file. Do you want to delete what was kept during the study?</p>
              {problem && (
                <p role="alert" className="text-body font-bold">
                  {problem}
                </p>
              )}
              <div className="flex flex-wrap gap-3">
                <Selectable group="top" order={31} disabled={busy} onSelect={() => void leave(true)} className={primaryButton}>
                  Leave and delete what was kept
                </Selectable>
                <Selectable group="top" order={32} disabled={busy} onSelect={() => void leave(false)} className={secondaryButton}>
                  Leave and keep it on this device
                </Selectable>
                <Selectable group="top" order={33} disabled={busy} onSelect={() => setStep("idle")} className={secondaryButton}>
                  Stay in the study
                </Selectable>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

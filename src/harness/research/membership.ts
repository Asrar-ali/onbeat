import { releaseStudyEvents } from "@/lib/metrics/store";
import { getSettings, setMetricsLog } from "@/lib/settings";
import { clearCapacityChanges } from "./capacity-log";
import type { StudyConfig } from "./study-config";
import { clearStudy, getStudy, saveStudy, type Study } from "./study";

/** What timing stats were set to when the person joined, so leaving can put it back. */
const BEFORE_KEY = "onbeat:study-metrics-before";

/**
 * Joins after the person has read and agreed to the consent text. `config` is the one that text showed: the saved consent version is made from it. The study counts timings, so
 * timing stats go on (the consent text says so); they stay on this device.
 */
export function joinStudy(code: string, now: number = Date.now(), config?: StudyConfig | null): Study {
  const study = saveStudy(code, now, config);
  try {
    // Kept once: joining again with a study already running must not record the study's own "on".
    if (localStorage.getItem(BEFORE_KEY) === null) localStorage.setItem(BEFORE_KEY, getSettings().metricsLog ? "on" : "off");
  } catch {}
  setMetricsLog(true);
  return study;
}

/**
 * Leaves: the tag comes off what was kept (or, with `deleteStats`, the stats kept during the study are deleted),
 * then the code is forgotten so nothing is tagged any more, and timing stats go back to what they were when the
 * person joined. The list of capacity changes exists only for the study, so it always goes. If the stored stats
 * cannot be changed this rejects and the person is still in the study, so they can try again.
 */
export async function leaveStudy({ deleteStats }: { deleteStats: boolean }): Promise<void> {
  const study = getStudy();
  if (study) await releaseStudyEvents(study.code, deleteStats);
  clearStudy();
  clearCapacityChanges();
  let before: string | null = null;
  try {
    before = localStorage.getItem(BEFORE_KEY);
    localStorage.removeItem(BEFORE_KEY);
  } catch {}
  if (before === "off") setMetricsLog(false);
}

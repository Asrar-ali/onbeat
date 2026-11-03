import { releaseStudyEvents } from "@/lib/metrics/store";
import { setMetricsLog } from "@/lib/settings";
import { clearCapacityChanges } from "./capacity-log";
import { clearStudy, getStudy, saveStudy, type Study } from "./study";

/**
 * Joins after the person has read and agreed to the consent text. The study counts timings, so
 * timing stats go on (the consent text says so); they stay on this device.
 */
export function joinStudy(code: string, now: number = Date.now()): Study {
  const study = saveStudy(code, now);
  setMetricsLog(true);
  return study;
}

/**
 * Leaves: the code is forgotten, so nothing is tagged any more, and the tag comes off what was kept.
 * With `deleteStats`, the stats kept during the study are deleted too. The list of capacity changes
 * exists only for the study, so it always goes.
 */
export async function leaveStudy({ deleteStats }: { deleteStats: boolean }): Promise<void> {
  const study = getStudy();
  clearStudy();
  clearCapacityChanges();
  if (study) await releaseStudyEvents(study.code, deleteStats);
}

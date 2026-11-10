import { getStudy } from "@/harness/research/study";
import { getSettings } from "@/lib/settings";
import { sanitizeEvent, type MetricEvent } from "./events";
import { addEvent } from "./store";

/** Whether events are being kept: the user turned it on, and this conversation isn't off the record. */
export function metricsActive(): boolean {
  const s = getSettings();
  return s.metricsLog && !s.offTheRecord;
}

/**
 * The one call the conversation makes at each moment. Does nothing at all, not even opening the
 * database, unless logging is on. Only the schema's fields are kept.
 */
export function logEvent(event: MetricEvent): void {
  if (!metricsActive()) return;
  // In a research study each event carries the study code (and so can be told apart from the rest).
  const study = getStudy();
  const clean = sanitizeEvent(study ? { ...event, study: study.code } : event);
  if (clean) void addEvent(clean);
}

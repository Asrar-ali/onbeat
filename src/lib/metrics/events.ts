import { isStudyCode } from "@/harness/research/study";

/**
 * The only things the measurement log can hold: which event, when, and for a chosen reply its place
 * in the list and how it was made. Never a word of what was said, typed or heard.
 */
export const EVENT_TYPES = ["partner_turn_end", "replies_shown", "reply_chosen", "floor_used", "audio_start"] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** typed: not one of the shown replies. edited: a shown reply, changed. accepted: a shown reply as it was. */
export const CHOICE_MODES = ["typed", "edited", "accepted"] as const;
export type ChoiceMode = (typeof CHOICE_MODES)[number];

export type MetricEvent = (
  | { type: "partner_turn_end"; at: number }
  | { type: "replies_shown"; at: number }
  | { type: "reply_chosen"; at: number; index: number | null; mode: ChoiceMode }
  | { type: "floor_used"; at: number }
  | { type: "audio_start"; at: number }
) & {
  /** The study code, on events made while the person was in a research study (see harness/research). */
  study?: string;
};

/**
 * Rebuilds an event from only the fields the schema allows, or null if it isn't one. Everything
 * written to or read from storage goes through here, so a stray field can never be kept.
 */
export function sanitizeEvent(raw: unknown): MetricEvent | null {
  const event = sanitizeFields(raw);
  if (!event) return null;
  const study = (raw as Record<string, unknown>).study;
  return typeof study === "string" && isStudyCode(study) ? { ...event, study } : event;
}

function sanitizeFields(raw: unknown): MetricEvent | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const at = r.at;
  if (typeof at !== "number" || !Number.isFinite(at)) return null;
  switch (r.type) {
    case "partner_turn_end":
    case "replies_shown":
    case "floor_used":
    case "audio_start":
      return { type: r.type, at };
    case "reply_chosen": {
      const mode = CHOICE_MODES.find((m) => m === r.mode);
      const index = r.index;
      if (!mode) return null;
      if (index !== null && !(typeof index === "number" && Number.isInteger(index) && index >= 0 && index < 100)) return null;
      return { type: "reply_chosen", at, index, mode };
    }
    default:
      return null;
  }
}

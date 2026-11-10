import type { CapacityMode, AbilityProfile } from "@/harness/ability/types";

/** "Under 1 minute", "12 minutes", "1 hour 5 minutes": a length of time for someone reading a printout. */
export function durationText(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 1) return "Under 1 minute";
  if (min < 60) return `${min} ${min === 1 ? "minute" : "minutes"}`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h} ${h === 1 ? "hour" : "hours"}${m ? ` ${m} ${m === 1 ? "minute" : "minutes"}` : ""}`;
}

/** "4.0 seconds", or "Not measured" when no line answered the other person's. */
export function replyText(ms: number | null): string {
  return ms === null ? "Not measured" : `${(ms / 1000).toFixed(1)} seconds`;
}

export const INPUT_NAME: Record<AbilityProfile["input"], string> = {
  touch: "Touch",
  keyboard: "Keyboard",
  switch: "Switch scanning",
  dwell: "Hold still on a button",
  voice: "Voice",
};

export const MODE_NAME: Record<CapacityMode, string> = {
  full: "Full screen",
  simple: "Simpler screen",
  minimal: "Simplest screen",
};

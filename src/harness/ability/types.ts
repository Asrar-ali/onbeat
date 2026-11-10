/**
 * What the person can do, as they declared it. Every field has a plain default (see DEFAULT_ABILITY),
 * so a profile that skipped the question still works.
 */
export interface AbilityProfile {
  v: 1;
  typing: "fluent" | "slow" | "none";
  hands: "two" | "left" | "right" | "unreliable";
  speech: "clear" | "slurred" | "quiet" | "none";
  hearing: "full" | "partial" | "none";
  vision: "full" | "low" | "none";
  reading: "full" | "short" | "keywords";
  input: "touch" | "keyboard" | "switch" | "dwell" | "voice";
}

/** The one-tap answer to "How is your energy today?". */
export type Energy = "good" | "okay" | "low";

/** How much the screen asks of the person right now. */
export type CapacityMode = "full" | "simple" | "minimal";

export interface CapacityInputs {
  profile: AbilityProfile;
  energyToday?: Energy;
  measured?: { medianTimeToSpeakMs?: number; undoRate?: number };
}

/** What the interface does in a capacity mode. */
export interface Adaptation {
  /** Replies shown at once. */
  options: 2 | 3;
  /** Longest reply, in words. */
  maxReplyWords: number;
  /** Smallest tap target, in px. */
  targetPx: 44 | 56 | 72;
  /** Step through choices for a one-switch user. */
  scanning: boolean;
  /** Choose by holding still on a target. */
  dwell: boolean;
  /** Read choices out loud. */
  readAloud: boolean;
  /** Ask before acting on something that could mean two things. */
  confirmAmbiguous: boolean;
  /** Keep controls within reach of this hand. */
  oneHand: "left" | "right" | null;
}

import type { AbilityProfile } from "./types";

export const DEFAULT_ABILITY: AbilityProfile = {
  v: 1,
  typing: "fluent",
  hands: "two",
  speech: "none",
  hearing: "full",
  vision: "full",
  reading: "full",
  input: "touch",
};

/** The allowed values of each choice, in the order they are offered. */
export const ABILITY_OPTIONS = {
  typing: ["fluent", "slow", "none"],
  hands: ["two", "left", "right", "unreliable"],
  speech: ["clear", "slurred", "quiet", "none"],
  hearing: ["full", "partial", "none"],
  vision: ["full", "low", "none"],
  reading: ["full", "short", "keywords"],
  input: ["touch", "keyboard", "switch", "dwell", "voice"],
} as const satisfies { [K in Exclude<keyof AbilityProfile, "v">]: readonly AbilityProfile[K][] };

export type AbilityField = keyof typeof ABILITY_OPTIONS;
export const ABILITY_FIELDS = Object.keys(ABILITY_OPTIONS) as AbilityField[];

/**
 * A stored or imported value made safe to use: any field that is missing or not one of the allowed
 * values falls back to its default, so old or damaged data never breaks the screen.
 */
export function normalizeAbility(raw: unknown, base: AbilityProfile = DEFAULT_ABILITY): AbilityProfile {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: Record<string, unknown> = { v: 1 };
  for (const field of ABILITY_FIELDS) {
    const allowed: readonly unknown[] = ABILITY_OPTIONS[field];
    out[field] = allowed.includes(source[field]) ? source[field] : base[field];
  }
  return out as unknown as AbilityProfile;
}

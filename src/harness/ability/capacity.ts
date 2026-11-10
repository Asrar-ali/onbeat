import type { Adaptation, AbilityProfile, CapacityInputs, CapacityMode } from "./types";

/** Past this share of undone choices, the screen gets simpler. */
const UNDO_LIMIT = 0.25;
/** Past this median time from their turn ending to the person speaking, the screen gets simpler. */
const SLOW_MS = 20_000;

/**
 * Today's mode from three sources: what the person declared, how their energy is today, and how
 * it has been going. The most reduced rule that applies wins.
 */
export function capacityMode({ profile, energyToday, measured }: CapacityInputs): CapacityMode {
  if (energyToday === "low" || profile.reading === "keywords" || profile.input === "switch" || profile.input === "dwell") return "minimal";
  if (
    energyToday === "okay" ||
    profile.reading === "short" ||
    profile.hands === "unreliable" ||
    (measured?.undoRate ?? 0) > UNDO_LIMIT ||
    (measured?.medianTimeToSpeakMs ?? 0) > SLOW_MS
  ) {
    return "simple";
  }
  return "full";
}

const BY_MODE: Record<CapacityMode, Pick<Adaptation, "options" | "maxReplyWords" | "targetPx" | "confirmAmbiguous">> = {
  full: { options: 3, maxReplyWords: 25, targetPx: 44, confirmAmbiguous: false },
  simple: { options: 3, maxReplyWords: 12, targetPx: 56, confirmAmbiguous: false },
  minimal: { options: 2, maxReplyWords: 8, targetPx: 72, confirmAmbiguous: true },
};

export function adaptation(mode: CapacityMode, p: AbilityProfile): Adaptation {
  return {
    ...BY_MODE[mode],
    scanning: p.input === "switch",
    dwell: p.input === "dwell",
    readAloud: p.vision === "none" || p.vision === "low" || p.reading === "keywords",
    oneHand: p.hands === "left" || p.hands === "right" ? p.hands : null,
  };
}

const PHRASES: { [K in keyof AbilityProfile]?: Partial<Record<string, string>> } = {
  typing: { slow: "types slowly", none: "cannot type" },
  hands: { left: "uses the left hand only", right: "uses the right hand only", unreliable: "hands are unreliable" },
  speech: { slurred: "speech is slurred", quiet: "speech is quiet", none: "does not speak aloud" },
  hearing: { partial: "hears only part", none: "cannot hear" },
  vision: { low: "has low vision", none: "cannot see the screen" },
  reading: { short: "reads short sentences only", keywords: "reads key words only" },
  input: { keyboard: "uses a keyboard", switch: "uses a switch", dwell: "selects by dwelling", voice: "uses their voice" },
};

const SUMMARY_MAX = 200;

/** One short line saying what the person can do, for prompts and the router. At most 200 characters. */
export function abilitySummary(p: AbilityProfile, mode: CapacityMode): string {
  const parts = (Object.keys(PHRASES) as (keyof typeof PHRASES)[]).flatMap((k) => {
    const phrase = PHRASES[k]?.[p[k] as string];
    return phrase ? [phrase] : [];
  });
  const text = `Capacity: ${mode}. ${parts.length ? `The person ${parts.join(", ")}.` : "No limits declared."}`;
  return text.length <= SUMMARY_MAX ? text : `${text.slice(0, SUMMARY_MAX - 1).trimEnd()}…`;
}

/** What the router needs to know: whether to keep things short and low-effort. */
export function routeHints(_p: AbilityProfile, mode: CapacityMode): { lowEnergy: boolean } {
  return { lowEnergy: mode === "minimal" };
}

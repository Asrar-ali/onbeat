import { describe, expect, it } from "vitest";
import { abilitySummary, adaptation, capacityMode, routeHints } from "./capacity";
import { ABILITY_OPTIONS, DEFAULT_ABILITY, normalizeAbility } from "./profile";
import type { AbilityProfile } from "./types";

const withProfile = (patch: Partial<AbilityProfile>): AbilityProfile => ({ ...DEFAULT_ABILITY, ...patch });

describe("DEFAULT_ABILITY", () => {
  it("is fluent, two hands, no speech, full hearing, vision and reading, touch", () => {
    expect(DEFAULT_ABILITY).toEqual({ v: 1, typing: "fluent", hands: "two", speech: "none", hearing: "full", vision: "full", reading: "full", input: "touch" });
  });
});

describe("capacityMode", () => {
  it("is full for the defaults, and for good energy", () => {
    expect(capacityMode({ profile: DEFAULT_ABILITY })).toBe("full");
    expect(capacityMode({ profile: DEFAULT_ABILITY, energyToday: "good" })).toBe("full");
  });

  it("is minimal when energy is low", () => {
    expect(capacityMode({ profile: DEFAULT_ABILITY, energyToday: "low" })).toBe("minimal");
  });

  it("is minimal for keyword readers and for switch and dwell users", () => {
    expect(capacityMode({ profile: withProfile({ reading: "keywords" }) })).toBe("minimal");
    expect(capacityMode({ profile: withProfile({ input: "switch" }) })).toBe("minimal");
    expect(capacityMode({ profile: withProfile({ input: "dwell" }) })).toBe("minimal");
  });

  it("stays minimal over a simple rule", () => {
    expect(capacityMode({ profile: withProfile({ reading: "keywords", hands: "unreliable" }), energyToday: "okay" })).toBe("minimal");
  });

  it("is simple for okay energy, short reading and unreliable hands", () => {
    expect(capacityMode({ profile: DEFAULT_ABILITY, energyToday: "okay" })).toBe("simple");
    expect(capacityMode({ profile: withProfile({ reading: "short" }) })).toBe("simple");
    expect(capacityMode({ profile: withProfile({ hands: "unreliable" }) })).toBe("simple");
  });

  it("does not change for one hand, slow typing, or keyboard and voice input alone", () => {
    const patches: Partial<AbilityProfile>[] = [{ hands: "left" }, { hands: "right" }, { typing: "slow" }, { typing: "none" }, { input: "keyboard" }, { input: "voice" }];
    for (const patch of patches) expect(capacityMode({ profile: withProfile(patch) })).toBe("full");
  });

  it("is simple when more than a quarter of choices are undone", () => {
    expect(capacityMode({ profile: DEFAULT_ABILITY, measured: { undoRate: 0.26 } })).toBe("simple");
    expect(capacityMode({ profile: DEFAULT_ABILITY, measured: { undoRate: 0.25 } })).toBe("full");
  });

  it("is simple when the median time to speak is over 20 seconds", () => {
    expect(capacityMode({ profile: DEFAULT_ABILITY, measured: { medianTimeToSpeakMs: 20_001 } })).toBe("simple");
    expect(capacityMode({ profile: DEFAULT_ABILITY, measured: { medianTimeToSpeakMs: 20_000 } })).toBe("full");
  });

  it("ignores measurements that are missing", () => {
    expect(capacityMode({ profile: DEFAULT_ABILITY, measured: {} })).toBe("full");
  });
});

describe("adaptation", () => {
  it("full: 3 options, 25 words, 44 px", () => {
    expect(adaptation("full", DEFAULT_ABILITY)).toEqual({
      options: 3,
      maxReplyWords: 25,
      targetPx: 44,
      scanning: false,
      dwell: false,
      readAloud: false,
      confirmAmbiguous: false,
      oneHand: null,
    });
  });

  it("simple: 3 options, 12 words, 56 px", () => {
    expect(adaptation("simple", DEFAULT_ABILITY)).toMatchObject({ options: 3, maxReplyWords: 12, targetPx: 56, confirmAmbiguous: false });
  });

  it("minimal: 2 options, 8 words, 72 px, and it confirms anything that could mean two things", () => {
    expect(adaptation("minimal", DEFAULT_ABILITY)).toMatchObject({ options: 2, maxReplyWords: 8, targetPx: 72, confirmAmbiguous: true });
  });

  it("scans for a switch and dwells for dwell, and for nothing else", () => {
    expect(adaptation("minimal", withProfile({ input: "switch" }))).toMatchObject({ scanning: true, dwell: false });
    expect(adaptation("minimal", withProfile({ input: "dwell" }))).toMatchObject({ scanning: false, dwell: true });
    expect(adaptation("full", withProfile({ input: "keyboard" }))).toMatchObject({ scanning: false, dwell: false });
  });

  it("reads aloud for low or no vision, and for keyword readers", () => {
    expect(adaptation("full", withProfile({ vision: "low" })).readAloud).toBe(true);
    expect(adaptation("full", withProfile({ vision: "none" })).readAloud).toBe(true);
    expect(adaptation("minimal", withProfile({ reading: "keywords" })).readAloud).toBe(true);
    expect(adaptation("full", withProfile({ reading: "short", hearing: "none" })).readAloud).toBe(false);
  });

  it("knows which hand is in use", () => {
    expect(adaptation("full", withProfile({ hands: "left" })).oneHand).toBe("left");
    expect(adaptation("full", withProfile({ hands: "right" })).oneHand).toBe("right");
    expect(adaptation("full", withProfile({ hands: "unreliable" })).oneHand).toBeNull();
    expect(adaptation("full", withProfile({ hands: "two" })).oneHand).toBeNull();
  });
});

describe("abilitySummary", () => {
  it("names the mode and says so when nothing limits the person", () => {
    expect(abilitySummary(withProfile({ speech: "clear" }), "full")).toBe("Capacity: full. No limits declared.");
  });

  it("lists what is declared in plain words", () => {
    const text = abilitySummary(withProfile({ hands: "left", speech: "slurred", reading: "short" }), "simple");
    expect(text).toContain("Capacity: simple.");
    expect(text).toContain("uses the left hand only");
    expect(text).toContain("speech is slurred");
    expect(text).toContain("reads short sentences only");
  });

  it("is never longer than 200 characters, whatever is declared", () => {
    let longest = 0;
    const keys = Object.keys(ABILITY_OPTIONS) as (keyof typeof ABILITY_OPTIONS)[];
    const walk = (i: number, p: Record<string, unknown>) => {
      if (i === keys.length) {
        for (const mode of ["full", "simple", "minimal"] as const) longest = Math.max(longest, abilitySummary(p as unknown as AbilityProfile, mode).length);
        return;
      }
      for (const value of ABILITY_OPTIONS[keys[i]]) walk(i + 1, { ...p, [keys[i]]: value });
    };
    walk(0, { v: 1 });
    expect(longest).toBeLessThanOrEqual(200);
  });
});

describe("routeHints", () => {
  it("flags low energy in minimal mode only", () => {
    expect(routeHints(DEFAULT_ABILITY, "minimal")).toEqual({ lowEnergy: true });
    expect(routeHints(DEFAULT_ABILITY, "simple")).toEqual({ lowEnergy: false });
    expect(routeHints(DEFAULT_ABILITY, "full")).toEqual({ lowEnergy: false });
  });
});

describe("normalizeAbility", () => {
  it("keeps good values and defaults the rest", () => {
    expect(normalizeAbility({ v: 1, typing: "slow", hands: "banana", reading: "short" })).toEqual({ ...DEFAULT_ABILITY, typing: "slow", reading: "short" });
  });

  it("gives the defaults for anything that is not an object", () => {
    expect(normalizeAbility(null)).toEqual(DEFAULT_ABILITY);
    expect(normalizeAbility("x")).toEqual(DEFAULT_ABILITY);
  });
});

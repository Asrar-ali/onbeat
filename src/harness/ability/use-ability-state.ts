"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { metricsActive } from "@/lib/metrics/log";
import { summarize } from "@/lib/metrics/derive";
import { readEvents } from "@/lib/metrics/store";
import type { KeyValue } from "@/lib/profiles/kv";
import { abilitySummary, adaptation as adaptationFor, capacityMode } from "./capacity";
import { DEFAULT_ABILITY } from "./profile";
import { dayKey, firstDay, loadAbility, loadEnergy, saveAbility, saveEnergy } from "./store";
import type { AbilityProfile, Adaptation, CapacityInputs, CapacityMode, Energy } from "./types";

/** Fewer timings than this say too little about how it is going. */
const MIN_TIMINGS = 5;

interface Loaded {
  profileId: string;
  profile: AbilityProfile;
  energy?: Energy;
  measured?: CapacityInputs["measured"];
  /** The day this profile was first opened here. */
  firstDay?: string;
  /** The day the question was waved away, from this browser tab's memory. */
  skippedDay?: string;
}

const skipKey = (profileId: string) => `onbeat:energy-skipped:${profileId}`;
function readSkipped(profileId: string): string | undefined {
  try {
    return sessionStorage.getItem(skipKey(profileId)) ?? undefined;
  } catch {
    return undefined;
  }
}
function writeSkipped(profileId: string, day: string) {
  try {
    sessionStorage.setItem(skipKey(profileId), day);
  } catch {}
}

/** How it has been going, from the timing log, and only while the person has that log on. */
async function measure(): Promise<CapacityInputs["measured"]> {
  if (!metricsActive()) return undefined;
  const { medianTimeToSpeakMs, timeToSpeakSamples } = summarize(await readEvents(), Date.now());
  return medianTimeToSpeakMs !== null && timeToSpeakSamples >= MIN_TIMINGS ? { medianTimeToSpeakMs } : undefined;
}

export interface AbilityState {
  /** What is saved for this profile has been read. */
  ready: boolean;
  profile: AbilityProfile;
  /** Today's answer, if there is one. */
  energy?: Energy;
  mode: CapacityMode;
  adaptation: Adaptation;
  /** One line about what the person can do, for prompts and the router. */
  summary: string;
  /** The once-a-day question has not been answered or waved away yet. */
  needsCheckIn: boolean;
  chooseEnergy: (energy: Energy) => Promise<void>;
  /** Saves nothing; the question is not asked again today. */
  skipCheckIn: () => void;
  changeProfile: (next: AbilityProfile) => Promise<void>;
}

interface Options {
  /** Null with no profile open (a demo): the defaults apply and nothing is asked or saved. */
  profileId: string | null;
  /** Where the profile database lives. Omit for the browser's own. */
  kv?: KeyValue;
  now?: () => Date;
}

/** The open profile's abilities, today's energy, and the capacity mode they give. */
export function useAbilityState({ profileId, kv, now = () => new Date() }: Options): AbilityState {
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!profileId) return;
    let live = true;
    const day = dayKey(now());
    void (async () => {
      const [profile, energy, measured, first] = await Promise.all([
        loadAbility(profileId, kv),
        loadEnergy(profileId, day, kv),
        measure().catch(() => undefined),
        firstDay(profileId, day, kv),
      ]);
      if (live) setLoaded({ profileId, profile, energy, measured, firstDay: first, skippedDay: readSkipped(profileId) });
    })();
    return () => {
      live = false;
    };
    // `now` is a clock, not a dependency: a new profile or storage is what asks for a fresh read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, kv]);

  const current = loaded && loaded.profileId === profileId ? loaded : null;
  const profile = current?.profile ?? DEFAULT_ABILITY;
  const energy = current?.energy;
  const measured = current?.measured;
  const mode = useMemo(() => capacityMode({ profile, energyToday: energy, measured }), [profile, energy, measured]);
  const adaptation = useMemo(() => adaptationFor(mode, profile), [mode, profile]);
  const summary = useMemo(() => abilitySummary(profile, mode), [profile, mode]);
  const today = dayKey(now());

  const chooseEnergy = useCallback(
    async (picked: Energy) => {
      if (!profileId) return;
      setLoaded((l) => (l && l.profileId === profileId ? { ...l, energy: picked } : l));
      await saveEnergy(profileId, dayKey(now()), picked, kv).catch(() => {});
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profileId, kv],
  );

  const skipCheckIn = useCallback(() => {
    if (!profileId) return;
    const day = dayKey(now());
    writeSkipped(profileId, day);
    setLoaded((l) => (l && l.profileId === profileId ? { ...l, skippedDay: day } : l));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  const changeProfile = useCallback(
    async (next: AbilityProfile) => {
      if (!profileId) return;
      setLoaded((l) => (l && l.profileId === profileId ? { ...l, profile: next } : l));
      await saveAbility(profileId, next, kv).catch(() => {});
    },
    [profileId, kv],
  );

  return {
    ready: profileId === null || current !== null,
    profile,
    energy,
    mode,
    adaptation,
    summary,
    // Not on the first day: the first spoken line comes before any question.
    needsCheckIn: current !== null && current.energy === undefined && current.skippedDay !== today && current.firstDay !== today,
    chooseEnergy,
    skipCheckIn,
    changeProfile,
  };
}

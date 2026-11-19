"use client";

import { useEffect, useState } from "react";
import { fetchWithSession } from "@/lib/session-client";

/**
 * Whether the server speaks an OnBeat voice from ElevenLabs (the stand-in, ELEVENLABS_STAND_IN=1 with no OnBeat voice
 * server). It is learned from the voice wake call, which says so in a header, so the screen makes no request of its own
 * (the emergency button needs none either way). Anything that must say it before then asks /api/voices, which gives a
 * yes or no and nothing else about it. Unknown or failing counts as "no": nothing is claimed that was not confirmed.
 */
let known: boolean | null = null;
let asking: Promise<boolean> | null = null;
const listeners = new Set<() => void>();

/** The header the wake call answers with when the stand-in is in use. */
export const STAND_IN_HEADER = "x-onbeat-stand-in";

export function setStandIn(value: boolean): void {
  if (known === value) return;
  known = value;
  for (const cb of [...listeners]) cb();
}

/** Asks the server once. */
export function loadStandIn(): Promise<boolean> {
  if (known !== null) return Promise.resolve(known);
  asking ??= (async () => {
    try {
      const res = await fetchWithSession("/api/voices");
      // Refused: ElevenLabs is off here, so nothing stands in.
      if (!res.ok) return known === null ? (setStandIn(false), false) : known;
      const data = (await res.json()) as { standIn?: unknown };
      setStandIn(data.standIn === true);
      return data.standIn === true;
    } catch {
      return false;
    } finally {
      asking = null;
    }
  })();
  return asking;
}

/** The answer if it is already known, else false. The voice engine reads it to give an ElevenLabs line a little longer. */
export function standInKnown(): boolean {
  return known === true;
}

/** For tests. */
export function resetStandIn(value: boolean | null = null): void {
  known = value;
  asking = null;
}

/**
 * True once the server has said an OnBeat voice is spoken by ElevenLabs. `skip`: not for this voice (it is made on this
 * device). `ask`: if the wake call has not said yet, ask the server now (a sheet or panel is open and is about to say where
 * lines go).
 */
export function useStandInVoice(skip = false, ask = false): boolean {
  const [on, setOn] = useState(known === true);
  useEffect(() => {
    const sync = () => setOn(known === true);
    listeners.add(sync);
    sync();
    return () => void listeners.delete(sync);
  }, []);
  useEffect(() => {
    if (!skip && ask) void loadStandIn();
  }, [skip, ask]);
  return skip ? false : on;
}

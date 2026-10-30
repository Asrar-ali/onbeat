import { idbKeyValue, type KeyValue } from "@/lib/profiles/kv";
import { legacySimpleLanguage } from "@/lib/settings";
import { abilityKey, energyKey } from "./keys";
import { DEFAULT_ABILITY, normalizeAbility } from "./profile";
import type { AbilityProfile, Energy } from "./types";

export { abilityKey, energyKey };

const ENERGIES: readonly Energy[] = ["good", "okay", "low"];

let browserKv: KeyValue | null = null;
/** The profile database, opened on first use so importing this file never touches storage. */
const defaultKv = () => (browserKv ??= idbKeyValue());

/** Today as yyyy-mm-dd on the person's own clock. */
export function dayKey(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The profile's abilities. A profile that never saved any gets the defaults, except that someone who
 * had "Fewer, simpler replies" on before abilities existed keeps shorter replies (`reading: "short"`).
 */
export async function loadAbility(profileId: string, kv: KeyValue = defaultKv()): Promise<AbilityProfile> {
  try {
    const stored = await kv.get<unknown>(abilityKey(profileId));
    if (stored !== undefined) return normalizeAbility(stored);
  } catch {}
  return legacySimpleLanguage() ? { ...DEFAULT_ABILITY, reading: "short" } : DEFAULT_ABILITY;
}

export async function saveAbility(profileId: string, p: AbilityProfile, kv: KeyValue = defaultKv()): Promise<void> {
  await kv.set(abilityKey(profileId), normalizeAbility(p));
}

export async function loadEnergy(profileId: string, day: string, kv: KeyValue = defaultKv()): Promise<Energy | undefined> {
  try {
    const stored = await kv.get<unknown>(energyKey(profileId, day));
    return ENERGIES.find((e) => e === stored);
  } catch {
    return undefined;
  }
}

export async function saveEnergy(profileId: string, day: string, e: Energy, kv: KeyValue = defaultKv()): Promise<void> {
  await kv.set(energyKey(profileId, day), e);
}

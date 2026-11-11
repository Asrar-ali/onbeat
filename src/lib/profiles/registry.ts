import { abilityKey, firstDayKey } from "@/harness/ability/keys";
import { agentSessionKey } from "@/harness/client/session-key";
import { emergencyKey } from "@/harness/emergency/store";
import { ledgerEventsKey } from "@/harness/ledger/events";
import { keepWordsKey, ledgerKey } from "@/harness/ledger/ledger";
import { predictKey } from "@/lib/predict/keys";
import { retirePredictor } from "@/lib/predict/retire";
import { scriptsKey } from "@/harness/scripts/keys";
import { learningKeys } from "@/lib/learning/keys";
import { clearSessionOf } from "@/lib/conversation/restore";
import { retireProfile } from "@/lib/learning/lifecycle";
import type { Persist, Snapshot } from "@/lib/memory/persist";
import { DEFAULT_VOICE, migrateChoice, type VoiceChoice } from "@/lib/voice/choices";
import { idbKeyValue, memoryKeyValue, type KeyValue } from "./kv";

export interface ProfileInfo {
  id: string;
  name: string;
  createdAt: number;
  /** How replies sound. Missing on profiles made before voices could be chosen. */
  voice?: VoiceChoice;
}

/** The profile's voice, with an older Kokoro choice moved to the nearest Chatterbox voice; else the default. */
export function profileVoice(p: ProfileInfo | null | undefined): VoiceChoice {
  return migrateChoice(p?.voice) ?? DEFAULT_VOICE;
}

interface RegistryState {
  version: 1;
  activeId: string | null;
  profiles: ProfileInfo[];
}

const LIST_KEY = "profiles";
/** Before profiles, one snapshot held everything, and it only ever came from the example people. */
const OLD_KEY = "snapshot";
export const NAME_MAX = 40;

export function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, " ").slice(0, NAME_MAX).trim();
}

/** Browser storage (this tab's and this device's) keyed by the profile's id, and the conversation saved for a reload. */
function forgetInBrowserStorage(id: string): void {
  for (const area of ["sessionStorage", "localStorage"] as const) {
    try {
      const store = window[area];
      for (const key of Object.keys(store)) if (key.split(":").includes(id)) store.removeItem(key);
    } catch {
      // Blocked: nothing was kept there.
    }
  }
  clearSessionOf(id);
}

/** The saved profiles, which one is open, and each profile's notes and phrases under its own key. */
export class ProfileRegistry {
  private constructor(
    private readonly kv: KeyValue,
    private state: RegistryState,
    readonly durable: boolean,
    private readonly now: () => number,
  ) {}

  static async open(kv: KeyValue, opts: { durable?: boolean; now?: () => number } = {}): Promise<ProfileRegistry> {
    const state = (await kv.get<RegistryState>(LIST_KEY)) ?? { version: 1, activeId: null, profiles: [] };
    await kv.del(OLD_KEY);
    return new ProfileRegistry(kv, state, opts.durable ?? true, opts.now ?? Date.now);
  }

  list(): ProfileInfo[] {
    return [...this.state.profiles];
  }

  active(): ProfileInfo | null {
    return this.state.profiles.find((p) => p.id === this.state.activeId) ?? null;
  }

  /** The storage profiles use. Learning keeps each profile's queue and suggestions here too. */
  get keyValue(): KeyValue {
    return this.kv;
  }

  async create(name: string, voice?: VoiceChoice): Promise<ProfileInfo> {
    const clean = cleanName(name);
    if (!clean) throw new Error("A profile needs a name");
    const profile = { id: crypto.randomUUID(), name: clean, createdAt: this.now(), ...(voice ? { voice } : {}) };
    await this.write({ ...this.state, activeId: profile.id, profiles: [...this.state.profiles, profile] });
    return profile;
  }

  async rename(id: string, name: string): Promise<void> {
    const clean = cleanName(name);
    if (!clean) throw new Error("A profile needs a name");
    await this.write({ ...this.state, profiles: this.state.profiles.map((p) => (p.id === id ? { ...p, name: clean } : p)) });
  }

  async setVoice(id: string, voice: VoiceChoice): Promise<void> {
    await this.write({ ...this.state, profiles: this.state.profiles.map((p) => (p.id === id ? { ...p, voice } : p)) });
  }

  async remove(id: string): Promise<void> {
    const profiles = this.state.profiles.filter((p) => p.id !== id);
    const activeId = this.state.activeId === id ? (profiles[0]?.id ?? null) : this.state.activeId;
    await this.kv.del(`profile:${id}`);
    retireProfile(id);
    for (const key of learningKeys(id)) await this.kv.del(key);
    await this.kv.del(abilityKey(id));
    await this.kv.del(firstDayKey(id));
    await this.kv.del(scriptsKey(id));
    retirePredictor(id);
    await this.kv.del(predictKey(id));
    // Everything else kept for this person: the emergency card and contacts, the Ask conversation, the record of
    // spoken lines and whether words were kept, the energy answers, and anything a later feature names with their id.
    for (const key of [emergencyKey(id), agentSessionKey(id), ledgerKey(id), keepWordsKey(id), ledgerEventsKey(id)]) await this.kv.del(key);
    for (const key of (await this.kv.keys?.().catch(() => [])) ?? []) if (key.split(":").includes(id)) await this.kv.del(key);
    forgetInBrowserStorage(id);
    await this.write({ ...this.state, activeId, profiles });
  }

  async setActive(id: string): Promise<void> {
    if (!this.state.profiles.some((p) => p.id === id)) return;
    await this.write({ ...this.state, activeId: id });
  }

  persistFor(id: string): Persist {
    const key = `profile:${id}`;
    return {
      durable: this.durable,
      load: async () => (await this.kv.get<Snapshot>(key)) ?? null,
      save: (snapshot) => this.kv.set(key, snapshot),
    };
  }

  uniqueName(name: string): string {
    const clean = cleanName(name) || "Profile";
    const taken = new Set(this.state.profiles.map((p) => p.name.toLowerCase()));
    if (!taken.has(clean.toLowerCase())) return clean;
    for (let n = 2; ; n++) {
      const candidate = `${clean} (${n})`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }

  private async write(state: RegistryState): Promise<void> {
    await this.kv.set(LIST_KEY, state);
    this.state = state;
  }
}

/** IndexedDB when it works (not in some private windows), otherwise memory for this visit. */
export async function openBrowserRegistry(): Promise<ProfileRegistry> {
  try {
    return await ProfileRegistry.open(idbKeyValue());
  } catch {
    return ProfileRegistry.open(memoryKeyValue(), { durable: false });
  }
}

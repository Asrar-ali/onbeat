import { normalizeAbility } from "@/harness/ability/profile";
import type { AbilityProfile } from "@/harness/ability/types";
import { readLedger, type LedgerEntry } from "@/harness/ledger/ledger";
import type { ChoiceMode, EventType, MetricEvent } from "@/lib/metrics/events";
import { readEvents } from "@/lib/metrics/store";
import type { KeyValue } from "@/lib/profiles/kv";
import { readCapacityChanges, type CapacityChange } from "./capacity-log";
import { getStudy, type Study } from "./study";

/** A timing event as the lab gets it: which, when, and for a chosen reply its place and how it was made. */
export interface ExportEvent {
  type: EventType;
  at: number;
  index?: number | null;
  mode?: ChoiceMode;
}

/** A ledger entry as the lab gets it: when, what kind, how it was made. No words, no hash. */
export interface ExportLedgerEntry {
  at: number;
  kind: LedgerEntry["kind"];
  how: LedgerEntry["how"];
  aiDrafted: boolean;
  tool?: string;
}

export interface StudyExport {
  v: 1;
  kind: "onbeat-study";
  study: Study;
  exportedAt: number;
  events: ExportEvent[];
  capacityChanges: CapacityChange[];
  ability: AbilityProfile;
  ledger: ExportLedgerEntry[];
}

/** A tool's name as the registry writes it: short, no spaces. Anything else is left out. */
const TOOL_NAME = /^[A-Za-z0-9_.:-]{1,40}$/;

/**
 * The file the lab gets, built field by field from what is allowed. Nothing is copied across whole,
 * so a stray field (words, a hash) cannot get in. Events from outside this study, and ledger entries
 * from before joining, are left out.
 */
export function buildStudyExport(input: {
  study: Study;
  events: readonly MetricEvent[];
  capacityChanges: readonly CapacityChange[];
  ability: AbilityProfile;
  ledger: readonly LedgerEntry[];
  now: number;
}): StudyExport {
  const { study } = input;
  return {
    v: 1,
    kind: "onbeat-study",
    study: { code: study.code, joinedAt: study.joinedAt, consentVersion: study.consentVersion },
    exportedAt: input.now,
    events: input.events
      .filter((e) => e.study === study.code)
      .map((e): ExportEvent => (e.type === "reply_chosen" ? { type: e.type, at: e.at, index: e.index, mode: e.mode } : { type: e.type, at: e.at })),
    capacityChanges: input.capacityChanges.map((c): CapacityChange => ({ at: c.at, mode: c.mode })),
    ability: normalizeAbility(input.ability),
    ledger: input.ledger
      .filter((e) => e.at >= study.joinedAt)
      .map((e): ExportLedgerEntry => {
        const out: ExportLedgerEntry = { at: e.at, kind: e.kind, how: e.how, aiDrafted: e.aiDrafted };
        if (e.tool !== undefined && TOOL_NAME.test(e.tool)) out.tool = e.tool;
        return out;
      }),
  };
}

/** Reads everything the file holds from this device. Throws when not in a study. */
export async function collectStudyExport(opts: { profileId: string | null; kv?: KeyValue; ability: AbilityProfile; now?: number }): Promise<StudyExport> {
  const study = getStudy();
  if (!study) throw new Error("Not in a study");
  const [events, ledger] = await Promise.all([
    readEvents(),
    opts.profileId ? readLedger(opts.profileId, opts.kv).catch((): LedgerEntry[] => []) : Promise.resolve<LedgerEntry[]>([]),
  ]);
  return buildStudyExport({ study, events, capacityChanges: readCapacityChanges(), ability: opts.ability, ledger, now: opts.now ?? Date.now() });
}

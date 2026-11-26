"use client";

import { CaretDown } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
import type { AbilityProfile } from "@/harness/ability/types";
import {
  CAPTION_SIZES,
  FLOOR_TONES,
  THEMES,
  type CaptionSize,
  type FloorTone,
  type ThemeChoice,
} from "@/lib/settings";
import type { EmergencyCard } from "@/harness/emergency/store";
import { InputSettings } from "@/harness/input/input-settings";
import { AbilityFields } from "./ability-setup";
import { EmergencyEditor } from "./emergency-editor";
import { holdLine } from "./floor-bar";
import { PredictSetting } from "./predict-setting";
import type { MetricsSummary } from "@/lib/metrics/derive";
import type { EngineChoice, VoiceChoice } from "@/lib/voice/choices";
import { ElevenLabsVoiceSettings } from "./elevenlabs-voice-settings";
import { cloudCaptionsHint, LEARNING_HINT, type CaptionServiceName } from "./privacy-copy";
import { useCaptionService } from "@/lib/hearing/caption-service";
import { SiteLinks } from "./site-footer";
import { hint, primaryButton, secondaryButton } from "./ui";
import { ALL_SETTINGS_SECTIONS, SCAN_LIT, openSettingsSections, rememberSettingsSections, type SettingsSectionId } from "./settings-sections";
import { ResearchSection } from "./research/research-section";
import type { KeyValue } from "@/lib/profiles/kv";
import { PicturesSetting } from "./pictures-setting";
import { WhatLeavesDevice } from "./what-leaves-device";
import { settingsVoiceLine, voiceMaker, type ServerVoiceMaker } from "./privacy-copy";
import { useStandInVoice } from "@/lib/voice/stand-in";
import { YourNumbers } from "./your-numbers";

const THEME_LABELS: Record<ThemeChoice, string> = {
  system: "Match this device",
  light: "Light",
  dark: "Dark",
  contrast: "High contrast",
};

const SIZE_LABELS: Record<CaptionSize, string> = {
  s: "Small",
  m: "Medium",
  l: "Large",
  xl: "Extra large",
};

const TONE_LABELS: Record<FloorTone, string> = {
  polite: "Polite",
  casual: "Casual",
};

const SHORTCUTS: [string, string][] = [
  ["1, 2, 3", "Speak a reply (when you're not in a text box)"],
  ["Alt+1, Alt+2", "Send a quick reaction"],
  ["Enter", "Speak what you typed"],
  ["Up arrow", "Move from the text box to the replies"],
  ["Esc", "Stop speaking, or clear the text box"],
];

/**
 * One part of Settings, folded under its heading. Its controls are in the page only while it is open, so a closed
 * part is never scanned or tabbed into, and the panel is a short list of headings instead of one very long page.
 */
function Section({ id, title, open, onToggle, children }: { id: SettingsSectionId; title: string; open: boolean; onToggle: (id: SettingsSectionId) => void; children: ReactNode }) {
  const headingId = `settings-${id}-heading`;
  const panelId = `settings-${id}-panel`;
  return (
    <div className="scroll-mb-24 rounded-card border-2 border-edge-strong">
      <h2 className="text-section font-bold">
        <button
          type="button"
          id={headingId}
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          data-settings-section={id}
          onClick={() => onToggle(id)}
          className="flex min-h-14 w-full scroll-mb-24 items-center justify-between gap-3 rounded-card px-4 text-left active:bg-ground"
        >
          {title}
          <CaretDown aria-hidden="true" size={22} weight="bold" className={`shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
        </button>
      </h2>
      {open && (
        <div id={panelId} role="region" aria-labelledby={headingId} className="flex flex-col gap-6 px-4 pt-2 pb-6">
          {children}
        </div>
      )}
    </div>
  );
}

/** A short choice shown as joined segments. They are still radio buttons: arrow keys, names and the screen reader's "1 of n" all work. */
function Segmented<T extends string>({
  legend,
  name,
  value,
  order,
  labels,
  onChange,
  describedBy,
  stackNarrow = false,
  pairNarrow = false,
  children,
}: {
  legend: string;
  name: string;
  value: T;
  /** The segments, in the order shown. */
  order: readonly T[];
  labels: Record<T, string>;
  onChange: (next: T) => void;
  describedBy?: string;
  /** One segment per row on a phone, so a long name never wraps to three lines. */
  stackNarrow?: boolean;
  /** Two segments per row on a very small phone, so a long name has room and the pills stay even. */
  pairNarrow?: boolean;
  children?: ReactNode;
}) {
  const legendId = `${name}-legend`;
  // A group, not a fieldset: a fieldset puts its padding under its legend, which breaks the rhythm between sections.
  return (
    <div
      role="group"
      aria-labelledby={legendId}
      aria-describedby={describedBy}
      className="flex flex-col gap-2"
    >
      <p id={legendId} className="mb-1 text-label font-bold">
        {legend}
      </p>
      <div
        className={`grid gap-1 rounded-card border-2 border-edge-strong bg-ground p-1 ${stackNarrow ? "max-sm:grid-cols-1!" : ""} ${pairNarrow ? "max-[22.5rem]:grid-cols-2!" : ""}`}
        style={{
          gridTemplateColumns: `repeat(${order.length}, minmax(0, 1fr))`,
        }}
      >
        {order.map((k) => (
          <label
            key={k}
            className={`relative grid min-h-14 cursor-pointer place-items-center rounded-control px-2 text-center text-label leading-5 font-bold has-[:checked]:bg-ink has-[:checked]:text-ground has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cue ${SCAN_LIT}`}
          >
            <input
              type="radio"
              name={name}
              value={k}
              checked={value === k}
              onChange={() => onChange(k)}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
            {labels[k]}
          </label>
        ))}
      </div>
      {children}
    </div>
  );
}

interface Props {
  theme: ThemeChoice;
  digitKeys: boolean;
  cloudCaptions: boolean;
  learning: boolean;
  joinLines: boolean;
  floorTone: FloorTone;
  autoHold: boolean;
  /** Buzz when they speak. The switch shows only with onBuzz. */
  buzz?: boolean;
  captionSize: CaptionSize;
  /** The open profile's abilities. The Abilities section shows only when this and onAbility are given (not in a demo). */
  ability?: AbilityProfile;
  /** Where the open profile's record lives, for the Research study section. It shows only with this and `ability` (not in a demo). */
  research?: { profileId: string | null; kv?: KeyValue };
  /** The open profile's emergency card. The editor shows only when this and onEmergency are given (not in a demo). */
  emergency?: EmergencyCard;
  onEmergency?: (card: EmergencyCard) => void;
  /** Whose card it is (the profile id): the editor starts afresh when it changes, so one profile's draft never carries to another. */
  emergencyFor?: string;
  /** The stored card could not be read: the editor stays away (saving would replace it) and this offers another try. */
  emergencyUnreadable?: boolean;
  onEmergencyRetry?: () => void;
  metricsLog: boolean;
  /** The last 7 days of the timing log; null until it has been read. */
  stats: MetricsSummary | null;
  /** Response gaps the reply timer has kept, in ms. */
  gaps: number[];
  voiceLabel?: string;
  voiceBasic?: boolean;
  /** Where the voice is made; missing means OnBeat's voice service. */
  voiceEngine?: EngineChoice;
  onVoice?: () => void;
  /** The open profile's voice and a way to save it from here (for the ElevenLabs voice list). */
  voiceChoice?: VoiceChoice;
  onVoiceChoice?: (choice: VoiceChoice) => void;
  /** The server speaks OnBeat voices from ElevenLabs. Left out, Settings asks the server. */
  standIn?: boolean;
  onTheme: (theme: ThemeChoice) => void;
  onDigitKeys: (on: boolean) => void;
  onCloudCaptions: (on: boolean) => void;
  onLearning: (on: boolean) => void;
  onJoinLines: (on: boolean) => void;
  onFloorTone: (tone: FloorTone) => void;
  onAutoHold: (on: boolean) => void;
  onBuzz?: (on: boolean) => void;
  onCaptionSize: (size: CaptionSize) => void;
  onAbility?: (next: AbilityProfile) => void;
  onMetricsLog: (on: boolean) => void;
  onClearStats: () => void;
  /** Which parts start open (tests pass "all"). Left out, Settings opens the way it was last left. */
  sections?: readonly SettingsSectionId[] | "all";
  /** The Done button that stays at the bottom of the panel, so closing never needs a scroll back up. */
  onDone?: () => void;
}

export function SettingsPanel({
  theme,
  digitKeys,
  cloudCaptions,
  learning,
  joinLines,
  floorTone,
  autoHold,
  buzz = false,
  captionSize,
  ability,
  research,
  emergency,
  onEmergency,
  emergencyFor,
  emergencyUnreadable,
  onEmergencyRetry,
  metricsLog,
  stats,
  gaps,
  voiceLabel,
  voiceBasic,
  voiceEngine = "server",
  onVoice,
  voiceChoice,
  onVoiceChoice,
  standIn: standInGiven,
  onTheme,
  onDigitKeys,
  onCloudCaptions,
  onLearning,
  onJoinLines,
  onFloorTone,
  onAutoHold,
  onBuzz,
  onCaptionSize,
  onAbility,
  onMetricsLog,
  onClearStats,
  sections,
  onDone,
}: Props) {
  const asked = useStandInVoice(voiceEngine !== "server", standInGiven === undefined);
  const standIn = standInGiven ?? asked;
  const captionService = useCaptionService(true);
  const serverVoiceMaker: ServerVoiceMaker = voiceEngine === "server" ? voiceMaker(Boolean(voiceChoice?.custom), standIn) : false;
  const [open, setOpen] = useState<SettingsSectionId[]>(() => (sections === "all" ? ALL_SETTINGS_SECTIONS : sections ? [...sections] : openSettingsSections()));
  const toggle = (id: SettingsSectionId) =>
    setOpen((now) => {
      const next = now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
      rememberSettingsSections(next);
      return next;
    });
  const part = (id: SettingsSectionId, title: string, children: ReactNode) => (
    <Section id={id} title={title} open={open.includes(id)} onToggle={toggle}>
      {children}
    </Section>
  );
  // Only a switch or dwell needs these settings; for touch there is nothing to set.
  const needsInputSettings = ability?.input === "switch" || ability?.input === "dwell";
  return (
    <div className="flex flex-col gap-3">
      {part(
        "look",
        "Look",
        <>
          <Segmented stackNarrow legend="Theme" name="theme" value={theme} order={THEMES} labels={THEME_LABELS} onChange={onTheme} />
          <Segmented legend="Caption size" name="caption-size" value={captionSize} order={CAPTION_SIZES} labels={SIZE_LABELS} onChange={onCaptionSize} describedBy="caption-size-hint" pairNarrow>
            <p id="caption-size-hint" className={hint}>
              Changes the other person&apos;s captions and the lines in the conversation.
            </p>
          </Segmented>
          {ability && onAbility && (
            <div className="flex flex-col gap-1">
              <label className={`flex min-h-12 cursor-pointer items-center gap-3 text-body ${SCAN_LIT}`}>
                <input
                  type="checkbox"
                  checked={ability.reading !== "full"}
                  onChange={(e) => onAbility({ ...ability, reading: e.target.checked ? "short" : "full" })}
                  aria-describedby="simple-language-hint"
                  className="size-6 shrink-0 accent-ink"
                />
                Fewer, simpler replies
              </label>
              <p id="simple-language-hint" className={hint}>
                Replies are kept to fewer words, so there is less to read.
              </p>
            </div>
          )}
        </>,
      )}
      {part(
        "voice",
        "Voice",
        <>
          {onVoice && (
            <div className="flex flex-col gap-1">
              <div className="flex min-h-12 items-center gap-3">
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-label font-bold">Voice</span>
                  <span className="text-body [overflow-wrap:anywhere]">{voiceLabel}</span>
                </div>
                <button type="button" onClick={onVoice} aria-label="Change voice" className={`${secondaryButton} shrink-0`}>
                  Change
                </button>
              </div>
              {/* One sentence about where the voice is made, never two that disagree. */}
              <p className={hint}>
                {settingsVoiceLine(voiceEngine, Boolean(voiceBasic), serverVoiceMaker)}
              </p>
            </div>
          )}
          {voiceChoice && onVoiceChoice && <ElevenLabsVoiceSettings choice={voiceChoice} onChange={onVoiceChoice} standIn={standIn} />}
          <div role="group" aria-labelledby="floor-tone-legend" className="flex flex-col gap-1">
            <p id="floor-tone-legend" className="mb-1 text-label font-bold">
              Tone of the quick lines
            </p>
            {FLOOR_TONES.map((tone) => (
              <div key={tone} className="flex flex-col">
                <label className={`flex min-h-12 cursor-pointer items-center gap-3 text-body ${SCAN_LIT}`}>
                  <input
                    type="radio"
                    name="floor-tone"
                    value={tone}
                    checked={floorTone === tone}
                    onChange={() => onFloorTone(tone)}
                    aria-describedby={`floor-tone-${tone}`}
                    className="size-6 shrink-0 accent-ink"
                  />
                  {TONE_LABELS[tone]}
                </label>
                <p id={`floor-tone-${tone}`} className={`pl-9 ${hint}`}>
                  {holdLine(tone)}
                </p>
              </div>
            ))}
          </div>
        </>,
      )}
      {ability && onAbility && needsInputSettings && part("choose", "How you choose things", <InputSettings input={ability.input} />)}
      {emergency && onEmergency && part("emergency", "Emergency card", <EmergencyEditor key={emergencyFor} card={emergency} onSave={onEmergency} bare />)}
      {!emergency &&
        emergencyUnreadable &&
        onEmergencyRetry &&
        part(
          "emergency",
          "Emergency card",
          <>
            <p role="alert" className="text-body font-bold">
              Couldn&apos;t open your emergency card. Try again.
            </p>
            <button type="button" onClick={onEmergencyRetry} className={`${secondaryButton} self-start`}>
              Try again
            </button>
          </>,
        )}
      {part(
        "replies",
        "Replies and keys",
        <>
          <PicturesSetting />
          <div className="flex flex-col gap-1">
            <label className={`flex min-h-12 cursor-pointer items-center gap-3 text-body ${SCAN_LIT}`}>
              <input type="checkbox" checked={autoHold} onChange={(e) => onAutoHold(e.target.checked)} aria-describedby="auto-hold-hint" className="size-6 shrink-0 accent-ink" />
              Auto-hold when I start typing
            </label>
            <p id="auto-hold-hint" className={hint}>
              If the other person is still talking, OnBeat says &quot;{holdLine(floorTone)}&quot; once for each turn they take.
            </p>
          </div>
          <PredictSetting />
          {onBuzz && (
            <div className="flex flex-col gap-1">
              <label className={`flex min-h-12 cursor-pointer items-center gap-3 text-body ${SCAN_LIT}`}>
                <input type="checkbox" checked={buzz} onChange={(e) => onBuzz(e.target.checked)} aria-describedby="buzz-hint" className="size-6 shrink-0 accent-ink" />
                Buzz when they speak
              </label>
              <p id="buzz-hint" className={hint}>
                Your phone buzzes for each new line from the other person. Some phones can&apos;t buzz from a web page.
              </p>
            </div>
          )}
          <div className="flex flex-col gap-1">
            <label className={`flex min-h-12 cursor-pointer items-center gap-3 text-body ${SCAN_LIT}`}>
              <input type="checkbox" checked={digitKeys} onChange={(e) => onDigitKeys(e.target.checked)} aria-describedby="digit-keys-hint" className="size-6 shrink-0 accent-ink" />
              Number keys speak replies
            </label>
            <p id="digit-keys-hint" className={hint}>
              Turn this off if you use voice control, so saying a number doesn&apos;t speak a reply.
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <label className={`flex min-h-12 cursor-pointer items-center gap-3 text-body ${SCAN_LIT}`}>
              <input type="checkbox" checked={joinLines} onChange={(e) => onJoinLines(e.target.checked)} aria-describedby="join-lines-hint" className="size-6 shrink-0 accent-ink" />
              Keep the other person&apos;s pauses in one line
            </label>
            <p id="join-lines-hint" className={hint}>
              When they pause for a moment and carry on, their words stay in one line, so replies answer the whole thing.
            </p>
          </div>
        </>,
      )}
      {ability &&
        onAbility &&
        part(
          "abilities",
          "Abilities",
          <>
            <p className={hint}>OnBeat shows fewer, bigger choices when these make things hard. They stay in this browser.</p>
            <AbilityFields value={ability} onChange={onAbility} idPrefix="settings-ability" />
          </>,
        )}
      {part(
        "privacy",
        "Privacy and data",
        <>
          <div className="flex flex-col gap-1">
            <label className={`flex min-h-12 cursor-pointer items-center gap-3 text-body ${SCAN_LIT}`}>
              <input type="checkbox" checked={cloudCaptions} onChange={(e) => onCloudCaptions(e.target.checked)} aria-describedby="cloud-captions-hint" className="size-6 shrink-0 accent-ink" />
              Clearer captions
            </label>
            <p id="cloud-captions-hint" className={hint}>
              {cloudCaptionsHint(captionService)}
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <label className={`flex min-h-12 cursor-pointer items-center gap-3 text-body ${SCAN_LIT}`}>
              <input type="checkbox" checked={learning} onChange={(e) => onLearning(e.target.checked)} aria-describedby="learning-hint" className="size-6 shrink-0 accent-ink" />
              Suggest notes from my conversations
            </label>
            <p id="learning-hint" className={hint}>
              {LEARNING_HINT}
            </p>
          </div>
          <YourNumbers on={metricsLog} onToggle={onMetricsLog} stats={stats} gaps={gaps} onClear={onClearStats} />
          {ability && research && <ResearchSection profileId={research.profileId} kv={research.kv} ability={ability} />}
          <LeavesDeviceFold voice={voiceEngine} elevenlabs={serverVoiceMaker} captions={captionService} />
        </>,
      )}
      {part(
        "about",
        "About OnBeat",
        <>
          <SiteLinks newTab feedback />
          {/* A keyboard list is no use on a phone; it shows where a keyboard or mouse is the main way in. */}
          <div className="hidden flex-col gap-2 pointer-fine:flex">
            <h3 className="text-label font-bold">Keyboard shortcuts</h3>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-label">
              {SHORTCUTS.map(([keys, action]) => (
                <div key={keys} className="contents">
                  <dt className="font-bold whitespace-nowrap">{keys}</dt>
                  <dd>{action}</dd>
                </div>
              ))}
            </dl>
          </div>
        </>,
      )}
      {onDone && (
        // Stays at the bottom of the panel while it scrolls (clear of the Select bar), so closing is always one press away.
        <div className="sticky bottom-[var(--scan-bar-h,0px)] -mx-5 -mb-5 border-t border-edge bg-surface px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={onDone} className={`${primaryButton} w-full`}>
            Done
          </button>
        </div>
      )}
    </div>
  );
}

/** What leaves this device: a plain line, and the full list behind a button so it is not a wall of text above everything else. */
function LeavesDeviceFold({ voice, elevenlabs, captions }: { voice: EngineChoice; elevenlabs: ServerVoiceMaker; captions: CaptionServiceName }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-body">OnBeat sends something only when a feature needs it. Each one says so.</p>
      <button type="button" aria-expanded={shown} onClick={() => setShown(!shown)} className={`${secondaryButton} self-start`}>
        {shown ? "Hide what leaves this device" : "Show what leaves this device"}
      </button>
      {shown && <WhatLeavesDevice voice={voice} elevenlabs={elevenlabs} captions={captions} />}
    </div>
  );
}

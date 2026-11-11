"use client";

import { CaretDown } from "@phosphor-icons/react";
import type { ReactNode } from "react";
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
import { CLOUD_CAPTIONS_HINT, LEARNING_HINT } from "./privacy-copy";
import { SiteLinks } from "./site-footer";
import { secondaryButton } from "./ui";
import { ResearchSection } from "./research/research-section";
import type { KeyValue } from "@/lib/profiles/kv";
import { PicturesSetting } from "./pictures-setting";
import { WhatLeavesDevice } from "./what-leaves-device";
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

/** One part of Settings: a heading (when it has none of its own) over its controls, 24 px apart. */
function SettingsGroup({
  title,
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-6">
      {title && <h2 className="text-section font-bold">{title}</h2>}
      {children}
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
        className={`grid gap-1 rounded-card border-2 border-edge-strong bg-ground p-1 ${stackNarrow ? "max-sm:grid-cols-1!" : ""}`}
        style={{
          gridTemplateColumns: `repeat(${order.length}, minmax(0, 1fr))`,
        }}
      >
        {order.map((k) => (
          <label
            key={k}
            className="relative grid min-h-14 cursor-pointer place-items-center rounded-control px-1 text-center text-label leading-5 font-bold has-[:checked]:bg-ink has-[:checked]:text-ground has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cue"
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
}: Props) {
  return (
    <div className="flex flex-col gap-8">
      <SettingsGroup title="Look">
        <Segmented
          stackNarrow
          legend="Theme"
          name="theme"
          value={theme}
          order={THEMES}
          labels={THEME_LABELS}
          onChange={onTheme}
        />
        <Segmented
          legend="Caption size"
          name="caption-size"
          value={captionSize}
          order={CAPTION_SIZES}
          labels={SIZE_LABELS}
          onChange={onCaptionSize}
          describedBy="caption-size-hint"
        >
          <p id="caption-size-hint" className="text-note text-muted">
            Changes the other person&apos;s captions and the lines in the
            conversation.
          </p>
        </Segmented>
      </SettingsGroup>
      <SettingsGroup title="Voice">
        {onVoice && (
          <div className="flex flex-col gap-1">
            <div className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex min-w-0 flex-col">
                <span className="text-label font-bold">Voice</span>
                <span className="text-body">{voiceLabel}</span>
              </div>
              <button
                type="button"
                onClick={onVoice}
                aria-label="Change voice"
                className={`${secondaryButton} ml-auto`}
              >
                Change
              </button>
            </div>
            {voiceBasic && (
              <p className="text-note text-muted">
                Using your device&apos;s voice
              </p>
            )}
            <p className="text-note text-muted">
              {voiceEngine === "server"
                ? "Lines you say are sent through OnBeat to our voice service to be spoken. They aren't stored."
                : "Lines you say are spoken on this device. They aren't sent to our voice service."}
            </p>
          </div>
        )}
        {voiceChoice && onVoiceChoice && <ElevenLabsVoiceSettings choice={voiceChoice} onChange={onVoiceChoice} />}
        <div
          role="group"
          aria-labelledby="floor-tone-legend"
          className="flex flex-col gap-1"
        >
          <p id="floor-tone-legend" className="mb-1 text-label font-bold">
            Tone of the quick lines
          </p>
          {FLOOR_TONES.map((tone) => (
            <div key={tone} className="flex flex-col">
              <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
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
              <p
                id={`floor-tone-${tone}`}
                className="pl-9 text-note text-muted"
              >
                {holdLine(tone)}
              </p>
            </div>
          ))}
        </div>
      </SettingsGroup>
      {ability && onAbility && (
        <SettingsGroup title="How you choose things">
          <InputSettings input={ability.input} />
        </SettingsGroup>
      )}
      {emergency && onEmergency && (
        <EmergencyEditor
          key={emergencyFor}
          card={emergency}
          onSave={onEmergency}
        />
      )}
      {!emergency && emergencyUnreadable && onEmergencyRetry && (
        <section
          aria-labelledby="emergency-unreadable"
          className="flex flex-col gap-3"
        >
          <h2 id="emergency-unreadable" className="text-label font-bold">
            Emergency card
          </h2>
          <p role="alert" className="text-body font-bold">
            Couldn&apos;t open your emergency card. Try again.
          </p>
          <button
            type="button"
            onClick={onEmergencyRetry}
            className={`${secondaryButton} self-start`}
          >
            Try again
          </button>
        </section>
      )}
      <details className="group/more flex flex-col gap-6 rounded-card border-2 border-edge-strong p-4 open:pb-6">
        <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 text-reply font-bold">
          More settings
          <CaretDown
            aria-hidden="true"
            size={22}
            weight="bold"
            className="shrink-0 transition-transform group-open/more:rotate-180"
          />
        </summary>
        <SettingsGroup>
          {ability && onAbility && (
            <section
              aria-labelledby="abilities-heading"
              className="flex flex-col gap-4"
            >
              <h2 id="abilities-heading" className="text-label font-bold">
                Abilities
              </h2>
              <div className="flex flex-col gap-1">
                <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
                  <input
                    type="checkbox"
                    checked={ability.reading !== "full"}
                    onChange={(e) =>
                      onAbility({
                        ...ability,
                        reading: e.target.checked ? "short" : "full",
                      })
                    }
                    aria-describedby="simple-language-hint"
                    className="size-6 shrink-0 accent-ink"
                  />
                  Fewer, simpler replies
                </label>
                <p id="simple-language-hint" className="text-note text-muted">
                  Replies are kept to fewer words, so there is less to read.
                </p>
              </div>
              <p className="text-note text-muted">
                OnBeat shows fewer, bigger choices when these make things hard.
                They stay in this browser.
              </p>
              <AbilityFields
                value={ability}
                onChange={onAbility}
                idPrefix="settings-ability"
              />
            </section>
          )}
        </SettingsGroup>
        <SettingsGroup title="Replies and keys">
          <PicturesSetting />
          <div className="flex flex-col gap-1">
            <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
              <input
                type="checkbox"
                checked={autoHold}
                onChange={(e) => onAutoHold(e.target.checked)}
                aria-describedby="auto-hold-hint"
                className="size-6 shrink-0 accent-ink"
              />
              Auto-hold when I start typing
            </label>
            <p id="auto-hold-hint" className="text-note text-muted">
              If the other person is still talking, OnBeat says &quot;
              {holdLine(floorTone)}&quot; once for each turn they take.
            </p>
          </div>
          <PredictSetting />
          {onBuzz && (
            <div className="flex flex-col gap-1">
              <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
                <input
                  type="checkbox"
                  checked={buzz}
                  onChange={(e) => onBuzz(e.target.checked)}
                  aria-describedby="buzz-hint"
                  className="size-6 shrink-0 accent-ink"
                />
                Buzz when they speak
              </label>
              <p id="buzz-hint" className="text-note text-muted">
                Your phone buzzes for each new line from the other person. Some
                phones can&apos;t buzz from a web page.
              </p>
            </div>
          )}
          <div className="flex flex-col gap-1">
            <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
              <input
                type="checkbox"
                checked={digitKeys}
                onChange={(e) => onDigitKeys(e.target.checked)}
                aria-describedby="digit-keys-hint"
                className="size-6 shrink-0 accent-ink"
              />
              Number keys speak replies
            </label>
            <p id="digit-keys-hint" className="text-note text-muted">
              Turn this off if you use voice control, so saying a number
              doesn&apos;t speak a reply.
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
              <input
                type="checkbox"
                checked={joinLines}
                onChange={(e) => onJoinLines(e.target.checked)}
                aria-describedby="join-lines-hint"
                className="size-6 shrink-0 accent-ink"
              />
              Keep the other person&apos;s pauses in one line
            </label>
            <p id="join-lines-hint" className="text-note text-muted">
              When they pause for a moment and carry on, their words stay in one
              line, so replies answer the whole thing.
            </p>
          </div>
        </SettingsGroup>
        <SettingsGroup title="Privacy and data">
          <div className="flex flex-col gap-1">
            <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
              <input
                type="checkbox"
                checked={cloudCaptions}
                onChange={(e) => onCloudCaptions(e.target.checked)}
                aria-describedby="cloud-captions-hint"
                className="size-6 shrink-0 accent-ink"
              />
              Clearer captions
            </label>
            <p id="cloud-captions-hint" className="text-note text-muted">
              {CLOUD_CAPTIONS_HINT}
            </p>
          </div>
          <div className="flex flex-col gap-1">
            <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
              <input
                type="checkbox"
                checked={learning}
                onChange={(e) => onLearning(e.target.checked)}
                aria-describedby="learning-hint"
                className="size-6 shrink-0 accent-ink"
              />
              Suggest notes from my conversations
            </label>
            <p id="learning-hint" className="text-note text-muted">
              {LEARNING_HINT}
            </p>
          </div>
          <YourNumbers
            on={metricsLog}
            onToggle={onMetricsLog}
            stats={stats}
            gaps={gaps}
            onClear={onClearStats}
          />
          {ability && research && (
            <ResearchSection
              profileId={research.profileId}
              kv={research.kv}
              ability={ability}
            />
          )}
          <WhatLeavesDevice voice={voiceEngine} elevenlabs={Boolean(voiceChoice?.custom)} />
        </SettingsGroup>
        <SettingsGroup>
          <section
            aria-labelledby="about-onbeat-heading"
            className="flex flex-col gap-2"
          >
            <h2 id="about-onbeat-heading" className="text-label font-bold">
              About OnBeat
            </h2>
            <SiteLinks newTab feedback />
          </section>
          <div className="flex flex-col gap-2">
            <h2 className="text-label font-bold">Keyboard shortcuts</h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-label">
              {SHORTCUTS.map(([keys, action]) => (
                <div key={keys} className="contents">
                  <dt className="font-bold whitespace-nowrap">{keys}</dt>
                  <dd>{action}</dd>
                </div>
              ))}
            </dl>
          </div>
        </SettingsGroup>
      </details>
    </div>
  );
}

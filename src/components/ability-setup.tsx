"use client";

import { ABILITY_FIELDS, ABILITY_OPTIONS, type AbilityField } from "@/harness/ability/profile";
import type { AbilityProfile } from "@/harness/ability/types";
import type { ReactNode } from "react";
import { hint, primaryButton, secondaryButton } from "./ui";

interface Question {
  legend: string;
  labels: Record<string, string>;
}

/** Plain words for each choice. Every label is different, so each radio has its own name. */
export const ABILITY_QUESTIONS: Record<AbilityField, Question> = {
  typing: { legend: "Can you type?", labels: { fluent: "Yes, easily", slow: "Slowly", none: "No, I can't type" } },
  hands: {
    legend: "Which hand do you use?",
    labels: { two: "Both hands", left: "Left hand only", right: "Right hand only", unreliable: "Neither hand is steady" },
  },
  speech: {
    legend: "How is your speech?",
    labels: { clear: "Clear", slurred: "Slurred", quiet: "Quiet", none: "I can't use my voice (I type or pick)" },
  },
  hearing: { legend: "Can you hear other people?", labels: { full: "Yes, I hear fine", partial: "I hear some", none: "I can't hear" } },
  vision: { legend: "Can you see the screen?", labels: { full: "Yes, I see fine", low: "I see with difficulty", none: "I can't see it" } },
  reading: {
    legend: "How much can you read?",
    labels: { full: "Full sentences", short: "Short sentences", keywords: "Only key words" },
  },
  input: {
    legend: "How do you press things?",
    labels: { touch: "Touch or mouse", keyboard: "Keyboard", switch: "A switch", dwell: "Hovering or looking (dwell)", voice: "My voice" },
  },
};

interface FieldsProps {
  value: AbilityProfile;
  onChange: (next: AbilityProfile) => void;
  /** Keeps the radio group names apart when two sets are on the page. */
  idPrefix: string;
  /** Left out of the list, e.g. when another control already sets it. */
  skip?: AbilityField[];
  /** Only these, in the usual order: one screen of the setup. */
  only?: readonly AbilityField[];
}

/** One group of radio buttons for each thing OnBeat adapts to. */
export function AbilityFields({ value, onChange, idPrefix, skip = [], only }: FieldsProps) {
  return (
    <div className="flex flex-col gap-6">
      {ABILITY_FIELDS.filter((f) => !skip.includes(f) && (!only || only.includes(f))).map((field) => (
        <fieldset key={field} className="flex flex-col gap-1">
          <legend className="mb-1 text-label font-bold">{ABILITY_QUESTIONS[field].legend}</legend>
          {ABILITY_OPTIONS[field].map((option) => (
            <label key={option} className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
              <input
                type="radio"
                name={`${idPrefix}-${field}`}
                value={option}
                checked={value[field] === option}
                onChange={() => onChange({ ...value, [field]: option })}
                className="size-6 shrink-0 accent-ink"
              />
              {ABILITY_QUESTIONS[field].labels[option]}
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

/** Setup asks in two short screens: how you press and type, then how you talk, hear and see. */
export const ABILITY_PARTS = {
  use: ["typing", "hands", "input"],
  senses: ["speech", "hearing", "vision", "reading"],
} as const satisfies Record<string, readonly AbilityField[]>;
export type AbilityPart = keyof typeof ABILITY_PARTS;

interface SetupProps {
  part: AbilityPart;
  /** All the choices so far; the parent keeps them so Back loses nothing. */
  value: AbilityProfile;
  onChange: (next: AbilityProfile) => void;
  onNext: () => void;
  /** Nothing is saved; the defaults apply. */
  onSkip: () => void;
  onBack?: () => void;
  /** The setup's Cancel button, if there is one. */
  cancel?: ReactNode;
}

/** One of the two setup screens about how the person uses their phone or computer. */
export function AbilitySetup({ part, value, onChange, onNext, onSkip, onBack, cancel }: SetupProps) {
  return (
    <div className="flex flex-col gap-6">
      {part === "use" && (
        <p className="max-w-[60ch] text-body text-muted">
          Tell OnBeat what is easy and what is hard. It shows fewer, bigger choices when you need them. You can skip this and change it any time in Settings.
        </p>
      )}
      <AbilityFields value={value} onChange={onChange} idPrefix="setup-ability" only={ABILITY_PARTS[part]} />
      <p className={hint}>This stays in this browser.</p>
      <div className="flex flex-wrap gap-3">
        {onBack && (
          <button type="button" onClick={onBack} className={secondaryButton}>
            Back
          </button>
        )}
        <button type="button" onClick={onSkip} className={secondaryButton}>
          Skip these questions
        </button>
        <button type="button" onClick={onNext} className={primaryButton}>
          Next
        </button>
        {cancel}
      </div>
    </div>
  );
}

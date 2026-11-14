"use client";

import { ABILITY_FIELDS, ABILITY_OPTIONS, type AbilityField } from "@/harness/ability/profile";
import type { AbilityProfile } from "@/harness/ability/types";
import type { ReactNode } from "react";
import { primaryButton, secondaryButton } from "./ui";

/** A sentence under an option that has a word some people will not know. Linked to the radio as its description. */
const OPTION_HELP: Partial<Record<AbilityField, Record<string, string>>> = {
  input: {
    switch: "One button that you press. OnBeat lights each choice in turn.",
    dwell: "Rest on a button, or look at it, and wait.",
  },
};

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

interface FieldsProps<T extends Partial<AbilityProfile>> {
  /** A whole profile (Settings) or only the answers given so far (setup): a field with no answer has no radio ticked. */
  value: T;
  onChange: (next: T) => void;
  /** Keeps the radio group names apart when two sets are on the page. */
  idPrefix: string;
  /** Left out of the list, e.g. when another control already sets it. */
  skip?: AbilityField[];
  /** Only these, in the usual order: one screen of the setup. */
  only?: readonly AbilityField[];
}

/** One group of radio buttons for each thing OnBeat adapts to. */
export function AbilityFields<T extends Partial<AbilityProfile>>({ value, onChange, idPrefix, skip = [], only }: FieldsProps<T>) {
  return (
    <div className="flex flex-col gap-6">
      {ABILITY_FIELDS.filter((f) => !skip.includes(f) && (!only || only.includes(f))).map((field) => (
        <fieldset key={field} className="flex flex-col gap-1">
          <legend className="mb-1 text-body font-bold">{ABILITY_QUESTIONS[field].legend}</legend>
          {ABILITY_OPTIONS[field].map((option) => {
            const help = OPTION_HELP[field]?.[option];
            const helpId = `${idPrefix}-${field}-${option}-help`;
            return (
              <div key={option} className="flex flex-col">
                <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body">
                  <input
                    type="radio"
                    name={`${idPrefix}-${field}`}
                    value={option}
                    checked={value[field] === option}
                    onChange={() => onChange({ ...value, [field]: option })}
                    aria-describedby={help ? helpId : undefined}
                    className="size-6 shrink-0 accent-ink"
                  />
                  {ABILITY_QUESTIONS[field].labels[option]}
                </label>
                {help && (
                  <p id={helpId} className="pl-9 text-label text-muted">
                    {help}
                  </p>
                )}
              </div>
            );
          })}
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
  /** The answers so far; the parent keeps them so Back loses nothing. A question not answered has no radio ticked. */
  value: Partial<AbilityProfile>;
  onChange: (next: Partial<AbilityProfile>) => void;
  onNext: () => void;
  /** Leaves the questions unanswered; the defaults apply to them. On the first screen that is both screens. */
  onSkip: () => void;
  onBack?: () => void;
  /** The setup's Cancel button, if there is one. */
  cancel?: ReactNode;
}

/**
 * The buttons that end a setup step: the main one first and, on a phone, full width, then Back, Skip and
 * Cancel in a row below. The same on every step, so the main action is always where the thumb expects it.
 */
export function StepActions({ next, others }: { next: ReactNode; others: ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col sm:flex-row [&>*]:max-sm:w-full">{next}</div>
      <div className="flex flex-wrap gap-3">{others}</div>
    </div>
  );
}

/** One of the two setup screens about how the person uses their phone or computer. */
export function AbilitySetup({ part, value, onChange, onNext, onSkip, onBack, cancel }: SetupProps) {
  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-[60ch] text-body text-muted">
        {part === "use"
          ? "Tell OnBeat what is easy and what is hard. It shows fewer, bigger choices when you need them. Pick the answers that fit you. You can leave any blank, and change them any time in Settings."
          : "Pick the answers that fit you. You can leave any blank."}
      </p>
      <AbilityFields value={value} onChange={onChange} idPrefix="setup-ability" only={ABILITY_PARTS[part]} />
      {part === "use" && value.input === "switch" && (
        <p role="status" className="max-w-[60ch] rounded-control border-2 border-edge-strong bg-raised px-4 py-3 text-body">
          With a switch, OnBeat lights one choice at a time. Press your switch to pick the lit one.
        </p>
      )}
      <StepActions
        next={
          <button type="button" onClick={onNext} className={primaryButton}>
            Next
          </button>
        }
        others={
          <>
            {onBack && (
              <button type="button" onClick={onBack} className={secondaryButton}>
                Back
              </button>
            )}
            {/* The first screen's Skip leaves out both screens, so it says so. */}
            <button type="button" onClick={onSkip} className={secondaryButton}>
              {part === "use" ? "Skip abilities" : "Skip"}
            </button>
            {cancel}
          </>
        }
      />
    </div>
  );
}

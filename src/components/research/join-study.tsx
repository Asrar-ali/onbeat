"use client";

import { useId, useState } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { Selectable, useSelectable } from "@/harness/input/selectable";
import { CONSENT_SECTIONS } from "@/harness/research/consent";
import { isStudyCode, normalizeStudyCode } from "@/harness/research/study";
import { hint, primaryButton, secondaryButton, textField } from "../ui";

interface Props {
  /** Called with the normalised code, only after the person has read the consent text and pressed I agree. */
  onJoin: (code: string) => void;
  /** Called when the person backs out: before the consent text, or with No thanks. */
  onCancel: () => void;
}

/**
 * Joining a research study: the study code, then the consent text, then an explicit I agree. Nothing is
 * joined, or kept, before I agree.
 */
export function JoinStudy({ onJoin, onCancel }: Props) {
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"code" | "consent">("code");
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const { adaptation } = useCapacity();
  const { register, size } = useSelectable<HTMLInputElement>({ group: "top", order: 0 });

  if (step === "consent") {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-body font-bold">Please read this before you decide.</p>
        {CONSENT_SECTIONS.map((section) => (
          <section key={section.id} aria-labelledby={`consent-${section.id}`} className="flex flex-col gap-1">
            <h3 id={`consent-${section.id}`} className="text-body font-bold">
              {section.heading}
            </h3>
            {section.lines.map((line) => (
              <p key={line} className="text-body">
                {line}
              </p>
            ))}
          </section>
        ))}
        <p className="text-body">
          Your study code is <span className="font-bold">{normalizeStudyCode(code)}</span>.
        </p>
        <div className="flex flex-wrap gap-3">
          <Selectable group="top" order={1} onSelect={() => onJoin(normalizeStudyCode(code))} className={primaryButton}>
            I agree
          </Selectable>
          <Selectable group="top" order={2} onSelect={onCancel} className={secondaryButton}>
            No thanks
          </Selectable>
          <Selectable group="top" order={3} onSelect={() => setStep("code")} className={secondaryButton}>
            Back
          </Selectable>
        </div>
      </div>
    );
  }

  const next = () => {
    if (!isStudyCode(normalizeStudyCode(code))) {
      setError("That code does not look right. Use 3 or more letters, numbers or dashes.");
      return;
    }
    setError(null);
    setStep("consent");
  };

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        next();
      }}
    >
      <label htmlFor={inputId} className="text-label font-bold">
        Study code
      </label>
      <input
        ref={register}
        id={inputId}
        type="text"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        aria-describedby={`${inputId}-hint`}
        aria-invalid={error ? true : undefined}
        style={{ ...size, minHeight: Math.max(48, adaptation.targetPx) }}
        className={textField}
      />
      <p id={`${inputId}-hint`} className={hint}>
        The research team gives you this code.
      </p>
      {error && (
        <p role="alert" className="text-label font-bold">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Selectable group="top" order={1} type="submit" className={primaryButton}>
          Continue
        </Selectable>
        <Selectable group="top" order={2} onSelect={onCancel} className={secondaryButton}>
          Cancel
        </Selectable>
      </div>
    </form>
  );
}

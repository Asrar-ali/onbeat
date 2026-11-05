"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { Selectable, useSelectable } from "@/harness/input/selectable";
import { consentSections } from "@/harness/research/consent";
import type { StudyConfig } from "@/harness/research/study-config";
import { isStudyCode, normalizeStudyCode } from "@/harness/research/study";
import { hint, primaryButton, secondaryButton, textField } from "../ui";

interface Props {
  /** The contact and REB number the consent text shows. The study cannot be joined without them. */
  config: StudyConfig;
  /** Called with the normalised code, only after the person has read the consent text and pressed I agree. */
  onJoin: (code: string) => void;
  /** Called when the person backs out: before the consent text, or with No thanks. */
  onCancel: () => void;
}

/** Whether the browser can read text out loud. It uses the device's speech; some browsers' voices are online ones, so this page makes no promise about them. */
function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}

/**
 * Joining a research study: the study code, then the consent text one section at a time, then an
 * explicit I agree on the last screen only. Back and No thanks are at the top and the bottom of every
 * screen. Nothing is joined, or kept, before I agree.
 */
export function JoinStudy({ config, onJoin, onCancel }: Props) {
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"code" | "consent">("code");
  const [page, setPage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const { adaptation } = useCapacity();
  const { register, size } = useSelectable<HTMLInputElement>({ group: "top", order: 0 });
  const sections = useMemo(() => consentSections(config), [config]);
  const [speaking, setSpeaking] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // A new screen of text: its heading is brought into view and focused, so a screen reader starts at the top and nobody scrolls back up.
  useEffect(() => {
    if (step !== "consent") return;
    headingRef.current?.focus();
    headingRef.current?.scrollIntoView?.({ block: "start" });
  }, [step, page]);

  useEffect(() => () => void (canSpeak() && window.speechSynthesis.cancel()), []);

  if (step === "consent") {
    const section = sections[page];
    const last = page === sections.length - 1;
    const goBack = () => {
      if (canSpeak()) window.speechSynthesis.cancel();
      setSpeaking(false);
      if (page === 0) setStep("code");
      else setPage(page - 1);
    };
    const readAloud = () => {
      if (!canSpeak()) return;
      window.speechSynthesis.cancel();
      if (speaking) return setSpeaking(false);
      const u = new SpeechSynthesisUtterance([section.heading, ...section.lines].join(". "));
      u.onend = u.onerror = () => setSpeaking(false);
      setSpeaking(true);
      window.speechSynthesis.speak(u);
    };
    // The same two ways out, above and below the text, so nobody has to scroll to leave.
    const exits = (base: number) => (
      <div className="flex flex-wrap gap-3">
        <Selectable group="top" order={base} onSelect={goBack} className={secondaryButton}>
          Back
        </Selectable>
        <Selectable group="top" order={base + 1} onSelect={onCancel} className={secondaryButton}>
          No thanks
        </Selectable>
      </div>
    );
    return (
      <div className="flex flex-col gap-4">
        {exits(1)}
        <p role="status" className="text-label font-bold">
          {page + 1} of {sections.length}
        </p>
        <section aria-labelledby={`consent-${section.id}`} className="flex flex-col gap-2">
          <h3 ref={headingRef} tabIndex={-1} id={`consent-${section.id}`} className="text-body font-bold outline-none">
            {section.heading}
          </h3>
          {section.lines.map((line) => (
            <p key={line} className="text-body">
              {line}
            </p>
          ))}
        </section>
        {canSpeak() && (
          <Selectable group="top" order={3} onSelect={readAloud} className={`${secondaryButton} self-start`}>
            {speaking ? "Stop reading" : "Read it aloud"}
          </Selectable>
        )}
        {last && (
          <>
            <p className="text-body">
              Your study code is <span className="font-bold">{normalizeStudyCode(code)}</span>.
            </p>
            <p className="text-body font-bold">Do you want to join the study?</p>
          </>
        )}
        <div className="flex flex-wrap gap-3">
          {last ? (
            <Selectable group="top" order={4} onSelect={() => onJoin(normalizeStudyCode(code))} className={primaryButton}>
              I agree
            </Selectable>
          ) : (
            <Selectable
              group="top"
              order={4}
              onSelect={() => {
                if (canSpeak()) window.speechSynthesis.cancel();
                setSpeaking(false);
                setPage(page + 1);
              }}
              className={primaryButton}
            >
              Next
            </Selectable>
          )}
        </div>
        {exits(5)}
      </div>
    );
  }

  const next = () => {
    if (!isStudyCode(normalizeStudyCode(code))) {
      setError("That code does not look right. Use 3 or more letters, numbers or dashes.");
      return;
    }
    setError(null);
    setPage(0);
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

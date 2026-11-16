"use client";

import { useEffect, useRef, useState } from "react";
import { dangerButton, hint, primaryButton, secondaryButton } from "@/components/ui";
import type { FieldAnswer } from "./field-review";

/** Set on <html> while the filled copy is on screen, so printing shows only the copy (see globals.css). */
export const PRINTING_CLASS = "printing-filled";

interface Props {
  answers: FieldAnswer[];
  onBack: () => void;
  onDone: () => void;
}

/**
 * The filled copy as a plain page the person can print or save as PDF with their browser. It is
 * not sent anywhere: they hand it over themselves.
 */
export function FilledPrint({ answers, onBack, onDone }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [sure, setSure] = useState(false);
  // The copy has just appeared: focus goes to its heading, so it is read out and a keyboard starts there.
  useEffect(() => heading.current?.focus(), []);
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add(PRINTING_CLASS);
    return () => root.classList.remove(PRINTING_CLASS);
  }, []);

  return (
    <div className="flex flex-col gap-4">
      <section id="filled-print" aria-labelledby="filled-print-h" className="flex flex-col gap-3 rounded-control border-2 border-edge bg-raised p-5 text-ink">
        <h2 id="filled-print-h" ref={heading} tabIndex={-1} className="text-reply font-bold outline-none">
          Your filled copy
        </h2>
        <dl className="flex flex-col gap-3">
          {answers.map((a) => (
            <div key={a.fieldId} className="flex flex-col gap-1 border-b border-edge pb-2">
              <dt className="text-label font-bold">{a.label}</dt>
              <dd className="text-body">{a.value || <span className="text-muted">(left blank)</span>}</dd>
            </div>
          ))}
        </dl>
      </section>
      <p className={hint}>Nothing has been sent anywhere. Print this or save it as a PDF, then give it to them yourself.</p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={() => window.print()} className={primaryButton}>
          Print or save as PDF
        </button>
        <button type="button" onClick={onBack} className={secondaryButton}>
          Go through the questions again
        </button>
        <button type="button" onClick={() => setSure(true)} className={secondaryButton}>
          Done
        </button>
      </div>
      {sure && (
        <div role="group" aria-label="Done?" className="flex flex-col gap-3 rounded-control border-2 border-ink p-4">
          <p className="text-body font-bold">Done? Your filled copy will be cleared.</p>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" autoFocus className={secondaryButton} onClick={() => setSure(false)}>
              Keep it
            </button>
            <button type="button" className={dangerButton} onClick={onDone}>
              Clear it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

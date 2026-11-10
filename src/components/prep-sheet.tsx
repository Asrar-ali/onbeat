"use client";

import type { ReactNode } from "react";
import type { PrepSheet as Sheet } from "@/harness/tools/appointments";
import { secondaryButton } from "./ui";

const NL = String.fromCharCode(10);

/** The sheet as plain text for printing, a text message or sharing. Parts with nothing in them, and the medications left off, are not in it. */
export function prepSheetText(sheet: Sheet, title = "Visit sheet"): string {
  const part = (heading: string, items: string[]) => (items.length ? [heading, ...items.map((i) => `- ${i}`), ""] : []);
  return [title, "", ...part("My questions", sheet.questions), ...part("My medications", sheet.medications), ...part("What changed", sheet.changes)].join(NL).trimEnd();
}

function Part({ heading, items, empty }: { heading: string; items: string[]; empty: string }) {
  return (
    <section aria-label={heading} className="flex flex-col gap-2">
      <h3 aria-hidden="true" className="text-label font-bold">
        {heading}
      </h3>
      {items.length ? (
        <ul className="flex list-disc flex-col gap-1 pl-6 text-body">
          {items.map((item, i) => (
            <li key={`${i}:${item}`}>{item}</li>
          ))}
        </ul>
      ) : (
        <p className="text-body text-muted">{empty}</p>
      )}
    </section>
  );
}

/**
 * The sheet for a visit: what the person wants to ask, their medications (only ones their notes name)
 * and what has changed. Print and Share show only when the screen that holds the sheet can do them.
 */
export function PrepSheet({ sheet, title = "Visit sheet", onPrint, onShare, extra }: { sheet: Sheet; title?: string; onPrint?: () => void; onShare?: () => void; /** Shown under the parts, above Print and Share. */ extra?: ReactNode }) {
  return (
    <article className="flex flex-col gap-4 rounded-control border-2 border-edge bg-raised p-5">
      <h2 className="text-reply font-bold">{title}</h2>
      <Part heading="My questions" items={sheet.questions} empty="No questions yet." />
      <Part heading="My medications" items={sheet.medications} empty={sheet.offered?.some((o) => o.part === "medications") ? "Tick a medicine below to add it." : "No medications in your notes."} />
      {sheet.notInNotes?.length ? <p className="text-label text-muted">Left off because your notes don&apos;t name them: {sheet.notInNotes.join(", ")}.</p> : null}
      <Part heading="What changed" items={sheet.changes} empty="Nothing new since the last visit." />
      {extra}
      {(onPrint || onShare) && (
        <div className="flex flex-wrap gap-3">
          {onPrint && (
            <button type="button" onClick={onPrint} className={secondaryButton}>
              Print
            </button>
          )}
          {onShare && (
            <button type="button" onClick={onShare} className={secondaryButton}>
              Share
            </button>
          )}
        </div>
      )}
    </article>
  );
}

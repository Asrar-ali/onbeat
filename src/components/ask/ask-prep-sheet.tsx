"use client";

import { useId, useState } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { useSelectable } from "@/harness/input/selectable";
import { addedReason, SOURCE_LABEL } from "@/harness/policy/lines";
import type { PrepSheet as Sheet } from "@/harness/tools/appointments";
import { PrepSheet, prepSheetText } from "../prep-sheet";

/**
 * The visit sheet in Ask OnBeat. Medications never go on it by themselves: one the notes name is offered, unticked, like the lines below. Only the person's own questions and changes are on it. Lines OnBeat
 * wrote (or took from the notes) are listed under it, unticked; ticking one puts it on the sheet that
 * is printed or shared.
 */
export function AskPrepSheet({ sheet, onPrint, onShare }: { sheet: Sheet; onPrint: (text: string) => void; onShare: (text: string) => void }) {
  const id = useId();
  const target = Math.max(48, useCapacity().adaptation.targetPx);
  const offered = sheet.offered ?? [];
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const extra = (part: "questions" | "changes" | "medications") => offered.filter((o, i) => o.part === part && ticked.has(i)).map((o) => o.text);
  const shown: Sheet = { ...sheet, questions: [...sheet.questions, ...extra("questions")], medications: [...sheet.medications, ...extra("medications")], changes: [...sheet.changes, ...extra("changes")] };
  const text = () => prepSheetText(shown);

  return (
    <PrepSheet
      sheet={shown}
      onPrint={() => onPrint(text())}
      onShare={() => onShare(text())}
      extra={
        offered.length ? (
          <section aria-labelledby={`${id}-offered`} className="flex flex-col gap-2 border-t-2 border-edge pt-4">
            <h3 id={`${id}-offered`} className="text-label font-bold">
              Not on your sheet
            </h3>
            <p className="text-body">You didn&apos;t say these. Tick one to put it on your sheet.</p>
            <ul className="flex flex-col gap-2">
              {offered.map((o, i) => (
                <li key={`${i}:${o.text}`} className="flex items-start gap-3">
                  <OfferBox
                    id={`${id}-o${i}`}
                    order={i}
                    label={o.text}
                    checked={ticked.has(i)}
                    onChange={(on) =>
                      setTicked((all) => {
                        const next = new Set(all);
                        if (on) next.add(i);
                        else next.delete(i);
                        return next;
                      })
                    }
                  />
                  <div className="flex min-w-0 flex-col gap-1">
                    <label htmlFor={`${id}-o${i}`} style={{ minHeight: target }} className="flex cursor-pointer items-center text-body font-semibold break-words">
                      {o.text}
                    </label>
                    <p id={`${id}-o${i}-tag`} className="text-label text-muted">
                      {SOURCE_LABEL[o.source]}
                      {o.source === "added" ? `. ${addedReason(o)}` : "."}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null
      }
    />
  );
}

/** A tick box a switch, dwell or tap reaches, at the person's target size: scanned after any card's Save and Don't save. */
function OfferBox({ id, order, label, checked, onChange }: { id: string; order: number; label: string; checked: boolean; onChange: (on: boolean) => void }) {
  const { adaptation } = useCapacity();
  const { register } = useSelectable<HTMLInputElement>({ group: "cards", order: 100_000 + order, label });
  const size = Math.max(32, Math.round(adaptation.targetPx / 2));
  return (
    <input
      ref={register}
      id={id}
      type="checkbox"
      checked={checked}
      aria-describedby={`${id}-tag`}
      onChange={(e) => onChange(e.target.checked)}
      style={{ width: size, height: size }}
      className="mt-1 shrink-0 accent-ink"
    />
  );
}

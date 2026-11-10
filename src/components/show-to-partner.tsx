"use client";

import { ArrowsClockwise, CaretLeft } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { ScanRegion } from "@/harness/input/selectable";
import { primaryButton, secondaryButton } from "./ui";

/** Very large type that still fits: the longer the line, the smaller the step. Sizes follow the screen, not the text-size setting. */
export function sizeFor(text: string): string {
  const n = text.length;
  if (n <= 12) return "text-[min(26vw,40vh)]";
  if (n <= 30) return "text-[min(15vw,24vh)]";
  if (n <= 70) return "text-[min(9vw,14vh)]";
  if (n <= 140) return "text-[min(6vw,9vh)]";
  return "text-[min(4.5vw,7vh)]";
}

interface Props {
  /** The last line that was spoken. */
  line: string | null;
  /** What is typed but not yet spoken: shown only while nothing has been spoken. */
  draft: string;
  onBack: () => void;
}

/**
 * The last spoken line, very large, for a person sitting across from you. It follows what is spoken
 * while it is open, and needs no network. Flip turns the words upside down for someone opposite.
 * Back or Escape leaves.
 */
export function ShowToPartner(props: Props) {
  return (
    <ScanRegion group="composer">
      <Body {...props} />
    </ScanRegion>
  );
}

function Body({ line, draft, onBack }: Props) {
  const { adaptation } = useCapacity();
  const size = { minHeight: Math.max(56, adaptation.targetPx) };
  const [flipped, setFlipped] = useState(false);
  const backRef = useRef<HTMLButtonElement>(null);
  const text = (line ?? draft).trim();

  useEffect(() => {
    backRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onBack();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onBack]);

  return (
    <div role="dialog" aria-modal="true" aria-label="Show to partner" className="fixed inset-0 z-50 flex flex-col gap-3 bg-ground p-4 text-ink">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <button ref={backRef} type="button" className={`${secondaryButton} flex items-center gap-2`} style={size} onClick={onBack}>
          <CaretLeft aria-hidden="true" size={22} weight="bold" />
          Back
        </button>
        <button type="button" className={`${primaryButton} flex items-center gap-2`} style={size} aria-pressed={flipped} onClick={() => setFlipped((f) => !f)}>
          <ArrowsClockwise aria-hidden="true" size={22} weight="bold" />
          Flip
        </button>
      </div>
      <div className="flex min-h-0 flex-1 overflow-y-auto" data-testid="partner-stage">
        <p
          aria-live="polite"
          data-flipped={flipped ? "true" : "false"}
          className={`m-auto w-full max-w-full text-center font-bold leading-[1.1] break-words text-balance ${text ? sizeFor(text) : "text-body text-muted"} ${flipped ? "rotate-180" : ""}`}
        >
          {text || "Nothing has been said yet. A line you say shows here."}
        </p>
      </div>
    </div>
  );
}

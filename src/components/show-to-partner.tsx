"use client";

import { ArrowsClockwise, CaretLeft } from "@phosphor-icons/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { primaryButton, secondaryButton } from "./ui";

/** The smallest the words get before the box scrolls instead. */
export const MIN_FONT_PX = 48;

/**
 * The largest size in px, from MIN_FONT_PX up to `max`, at which `fits` still says yes. Pure so it can be
 * tested without a layout engine.
 */
export function largestFit(max: number, fits: (px: number) => boolean): number {
  if (max <= MIN_FONT_PX) return MIN_FONT_PX;
  if (fits(max)) return max;
  let lo = MIN_FONT_PX;
  let hi = max;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

interface Props {
  /** The last line that was said and played. */
  line: string | null;
  /** What is typed in the composer but not yet said: it is in the box only while "Show what I'm typing" is on. */
  draft: string;
  /** The box and the composer are one draft: this keeps them in step. */
  onDraftChange: (text: string) => void;
  /** Says the line through the normal speak path. False when nothing was said. */
  onSpeak: (text: string) => boolean;
  onBack: () => void;
}

/**
 * The last spoken line, very large, for a person sitting across from you. It follows what is said
 * while it is open, and needs no network. Flip turns the words upside down for someone opposite.
 * It is a true modal (the page behind is inert, focus stays inside, a switch scans only its controls).
 * Back or Escape leaves.
 */
export function ShowToPartner({ line, draft, onDraftChange, onSpeak, onBack }: Props) {
  const { adaptation } = useCapacity();
  const size = { minHeight: Math.max(56, adaptation.targetPx) };
  const ref = useRef<HTMLDialogElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLParagraphElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const onBackRef = useRef(onBack);
  /** The screen closing the dialog itself (it is being taken away, or React tried the effect twice in development) is not the person leaving. */
  const closedByScreen = useRef(false);
  useEffect(() => {
    onBackRef.current = onBack;
  });
  const [flipped, setFlipped] = useState(false);
  // Off each time it opens: what is typed is private until the person chooses to show it.
  const [typing, setTyping] = useState(false);
  const [fontPx, setFontPx] = useState(MIN_FONT_PX);

  const text = (typing ? draft : (line ?? "")).trim();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    dialog.showModal();
    return () => {
      if (dialog.open) {
        closedByScreen.current = true;
        dialog.close();
      }
    };
  }, []);

  /** The biggest size at which all the words are inside the box; up to 20% of the width. */
  const fit = useCallback(() => {
    const box = stage.current;
    const p = typing ? boxRef.current : textRef.current;
    if (!box || !p) return;
    const max = Math.min(window.innerWidth * 0.2, box.clientHeight);
    const best = largestFit(Math.floor(max), (px) => {
      p.style.fontSize = `${px}px`;
      return p.scrollHeight <= box.clientHeight && p.scrollWidth <= box.clientWidth;
    });
    // The probing left the last size it tried on the element: put the answer there, whatever React already holds.
    p.style.fontSize = `${best}px`;
    setFontPx(best);
  }, [typing]);

  useLayoutEffect(() => {
    // Fitted again whenever the words change.
    fit();
    // The words change size when the font arrives, so they are fitted again then.
    void document.fonts?.ready.then(fit);
    const box = stage.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [fit, text]);

  return (
    <dialog
      ref={ref}
      aria-label="Show to partner"
      className="m-0 flex h-dvh max-h-none w-dvw max-w-none flex-col gap-3 border-0 bg-ground p-4 text-ink open:flex"
      onClose={() => {
        if (closedByScreen.current) {
          closedByScreen.current = false;
          return;
        }
        // Back to where the person was; if that is gone (a menu entry), to the menu button.
        const back = opener.current;
        opener.current = null;
        onBackRef.current();
        // After the screen has taken the dialog away.
        requestAnimationFrame(() => (back?.isConnected ? back : document.querySelector<HTMLElement>("[data-scan-menu-button]"))?.focus());
      }}
      onKeyDown={(e) => {
        // Handled here, so the screen's own Escape (stop speaking, clear the box) doesn't run too.
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        ref.current?.close();
      }}
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <button type="button" autoFocus className={`${secondaryButton} flex items-center gap-2 px-4 text-label`} style={size} onClick={() => ref.current?.close()}>
          <CaretLeft aria-hidden="true" size={22} weight="bold" />
          Back
        </button>
        <button type="button" className={`${primaryButton} flex items-center gap-2 px-4 text-label`} style={size} aria-pressed={flipped} onClick={() => setFlipped((f) => !f)}>
          <ArrowsClockwise aria-hidden="true" size={22} weight="bold" />
          Flip
        </button>
        <label className="ml-auto flex items-center gap-2 text-label font-bold" style={size}>
          <input type="checkbox" data-scan-label="Show what I'm typing" className="size-6" checked={typing} onChange={(e) => setTyping(e.target.checked)} />
          Show what I&apos;m typing
        </label>
      </div>
      <div ref={stage} className="flex min-h-0 flex-1 overflow-y-auto" data-testid="partner-stage">
        <div className={`m-auto flex w-full max-w-full flex-col items-center gap-2 text-center ${typing ? "h-full" : ""} ${flipped ? "rotate-180" : ""}`} data-flipped={flipped ? "true" : "false"}>
          {typing ? (
            <>
              <p key="typing-label" className="shrink-0 text-label font-bold text-muted">Typing…</p>
              <textarea
                ref={boxRef}
                aria-label="What to say"
                value={draft}
                onChange={(e) => onDraftChange(e.target.value)}
                placeholder="Type here"
                style={{ fontSize: `${fontPx}px` }}
                className="min-h-0 w-full flex-1 resize-none rounded-control border-2 border-muted bg-raised p-3 text-center font-bold leading-[1.1] text-ink placeholder:text-muted"
              />
            </>
          ) : (
            <p
              key="line"
              ref={textRef}
              aria-live="polite"
              style={text ? { fontSize: `${fontPx}px` } : undefined}
              className={`w-full max-w-full font-bold leading-[1.1] break-words text-balance ${text ? "" : "text-body text-muted"}`}
            >
              {text || "Nothing has been said yet. A line you say shows here."}
            </p>
          )}
        </div>
      </div>
      {typing && (
        <button
          type="button"
          className={`${primaryButton} shrink-0 text-label`}
          style={size}
          disabled={draft.trim() === ""}
          onClick={() => {
            // The normal speak path says it (and records it, or marks it Not played); the spoken line is shown once it was played.
            if (onSpeak(draft)) setTyping(false);
          }}
        >
          Speak
        </button>
      )}
    </dialog>
  );
}

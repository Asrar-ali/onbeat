"use client";

import { Stop } from "@phosphor-icons/react";
import { forwardRef, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { useScanHolding } from "@/harness/input/scan-context";
import { ScanRegion, Selectable } from "@/harness/input/selectable";
import type { SuggestStatus } from "@/lib/conversation/reducer";
import type { Reply } from "@/lib/types";
import { PictureCue } from "@/lib/pictures/picture-cue";
import { CueLight } from "./cue-light";

/** Room kept for this many replies, so the list doesn't change height as they come and go. */
const SLOTS = 3;
/** A reply row is the tap target plus its padding: 44 px gives the usual 4rem (64 px). */
const ROW_PADDING = 20;
const ROW_GAP = 12;

interface Props {
  replies: Reply[];
  /** Keep room for three replies even before there are any (once a conversation has started). */
  reserve?: boolean;
  speaking: string | null;
  status: SuggestStatus;
  /**
   * The replies were made for an earlier line and new ones are on their way: shown dimmed, in place and
   * at the same height, but they can't be chosen (UX-05).
   */
  stale?: boolean;
  /** The reply itself comes with its text, so a reply held on screen after the list moved on is still known for what it was. */
  onSpeak: (text: string, opts?: { reply?: Reply }) => void;
  onStop: () => void;
  /** A pointer or the keyboard reached a reply: its voice clip can be made ahead of the tap. */
  onPrefetch?: (text: string) => void;
  /** Shown to the right of the cue light (quick reactions). */
  aside?: ReactNode;
  /** Shown between the cue row and the replies (a held health question): it names what will not be answered, so it comes before them. */
  above?: ReactNode;
  /** Shown under the replies (your phrases), so the replies are the first thing under the cue light. */
  below?: ReactNode;
  /** Replies cannot come right now (no internet, or the reply service is down): the empty list says what to do instead. */
  unavailable?: boolean;
  /** How many replies there is room for (the capacity mode's option count). */
  slots?: number;
  /** The smallest tap target, in px (the capacity mode's target size). */
  targetPx?: number;
}

export const ReplyList = forwardRef<HTMLElement, Props>(function ReplyList({ replies: arrived, reserve = false, speaking, status, stale = false, onSpeak, onStop, onPrefetch, aside, above, below, unavailable = false, slots = SLOTS, targetPx = 44 }, ref) {
  // While a switch's highlight is in the replies they stay as they were: new ones wait until it moves on, so a press never lands on a different reply.
  const holding = useScanHolding("replies");
  const [held, setHeld] = useState<Reply[] | null>(null);
  if (holding && held === null && arrived.length > 0) setHeld(arrived);
  else if (!holding && held !== null) setHeld(null);
  const replies = holding && held ? held : arrived;
  const rowPx = targetPx + ROW_PADDING;
  // The usual size is left to the classes, so the layout is exactly what it was.
  const sized = slots !== SLOTS || targetPx !== 44;
  const rowStyle = targetPx !== 44 ? { minHeight: rowPx } : undefined;
  // One hand: the replies are in the half of the screen that hand reaches.
  const hand = useCapacity().adaptation.oneHand;
  // A reply that has focus when it goes stale becomes disabled and the browser drops focus: keep it on the list instead, so a keyboard user is not sent back to the top of the page.
  const own = useRef<HTMLElement | null>(null);
  const hadFocus = useRef(false);
  const setRef = useCallback(
    (node: HTMLElement | null) => {
      own.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  // New replies are on the screen when they arrive: a tray that was scrolled down (to the phrases, or by a focus in the type row) goes back to its top. Not while the person is on a reply.
  const newest = arrived.map((r) => r.text).join("|");
  useEffect(() => {
    if (newest === "") return;
    const tray = own.current?.closest<HTMLElement>(".tray");
    const active = document.activeElement;
    if (tray && !(active instanceof HTMLElement && active.closest("ol") && own.current?.contains(active))) tray.scrollTop = 0;
  }, [newest]);
  useLayoutEffect(() => {
    const active = document.activeElement;
    const dropped = active === null || active === document.body || (active instanceof HTMLButtonElement && active.disabled);
    if (stale && hadFocus.current && dropped) own.current?.focus({ preventScroll: true });
    if (!stale) hadFocus.current = false;
  }, [stale]);
  return (
    <section
      ref={setRef}
      onFocusCapture={(e) => {
        hadFocus.current = e.target instanceof HTMLElement && e.target.closest("ol") !== null;
      }}
      onBlurCapture={(e) => {
        // Focus moved on to something else (not dropped by a button being disabled).
        if (e.relatedTarget !== null) hadFocus.current = false;
      }}
      id="replies"
      tabIndex={-1}
      aria-labelledby="replies-heading"
      className="flex flex-col gap-3 outline-none"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 max-sm:gap-x-3">
        <h2 id="replies-heading" className="sr-only">
          Replies
        </h2>
        <CueLight status={status} />
        <div className="ml-auto">
          <ScanRegion group="replies" order={100}>
            {aside}
          </ScanRegion>
        </div>
      </div>
      {above}
      {replies.length === 0 && status === "thinking" ? (
        // One thinking state: the same three rows the replies will fill (so nothing jumps), still, and one plain line saying what is going on. The instruction below is for when nothing is on its way.
        <div className="flex flex-col gap-3" data-thinking>
          <p role="status" className="text-body text-muted">
            Thinking of replies…
          </p>
          <ol aria-hidden="true" className="flex flex-col gap-3">
            {Array.from({ length: slots }, (_, i) => (
              <li key={i} className="min-h-16 rounded-card border-2 border-dashed border-edge-strong bg-ground motion-safe:animate-pulse max-sm:[html[data-tight]_&]:min-h-14 sm:min-h-[4.5rem]" style={rowStyle} />
            ))}
          </ol>
        </div>
      ) : replies.length === 0 ? (
        // Room for three rows is kept from 640 px up (nothing jumps as replies come); a phone gives the room to the thread instead.
        <div className={`text-body text-muted ${reserve ? "sm:min-h-[15rem]" : "max-sm:[html[data-tight]_&]:hidden"}`} style={reserve && sized ? { minHeight: slots * rowPx + (slots - 1) * ROW_GAP } : undefined}>
          {unavailable ? (
            <p role="status" className="text-ink">
              Replies can&apos;t load right now. Type your answer, or tap a phrase.
            </p>
          ) : (
            // Said once, here, rather than as a banner over the first screen (UX2-F15). The thread above says what to do first.
            !reserve && <p className="text-label">Add or change notes about you any time from the profile menu.</p>
          )}
        </div>
      ) : (
        <ol
          data-one-hand={hand ?? undefined}
          aria-busy={stale || undefined}
          data-stale={stale || undefined}
          className={`flex flex-col gap-3 transition-opacity duration-150 ${stale ? "opacity-50" : ""} ${hand ? `w-3/4 min-w-0 ${hand === "right" ? "ml-auto" : "mr-auto"}` : ""}`}
        >
          {replies.map((reply, i) => {
            const isSpeaking = speaking === reply.text;
            return (
              <li key={`${i}-${reply.text}`}>
                <Selectable
                  group="replies"
                  order={i}
                  label={reply.text}
                  aria-keyshortcuts={stale ? undefined : String(i + 1)}
                  aria-label={isSpeaking ? `Stop saying: ${reply.text}` : undefined}
                  // Disabled (so a switch or dwell skips it too) until replies for the current line arrive.
                  disabled={stale}
                  aria-disabled={stale || undefined}
                  onSelect={() => (isSpeaking ? onStop() : onSpeak(reply.text, { reply }))}
                  // A touch also comes first as a pointer, a moment before the tap.
                  onPointerEnter={() => onPrefetch?.(reply.text)}
                  onFocus={() => onPrefetch?.(reply.text)}
                  style={rowStyle}
                  className={`reply-in flex min-h-16 max-sm:[html[data-tight]_&]:min-h-14 sm:min-h-[4.5rem] w-full items-center ${hand ? "gap-2" : "gap-4"} rounded-card border-2 py-3 text-left ${hand ? "px-3" : "px-4"} transition-[border-color,background-color,transform] duration-150 active:translate-y-px ${
                    isSpeaking ? "border-ink bg-cue text-on-cue" : "border-edge-strong bg-raised text-ink shadow-lift hover:border-ink"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`grid size-9 shrink-0 place-items-center rounded-full border-2 text-label font-bold ${
                      isSpeaking ? "border-on-cue" : "border-muted bg-ground text-ink"
                    }`}
                  >
                    {isSpeaking ? <Stop weight="fill" size={16} /> : i + 1}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-card font-semibold break-words">
                      {/* No picture while the replies are out of date: nothing there is to be chosen. */}
                      {!stale && <PictureCue text={reply.text} line className="mr-2 inline-block" />}
                      {reply.text}
                    </span>
                    {reply.source === "phrase" && <span className="text-label text-muted">From your phrases</span>}
                    {reply.source === "notes" && <span className="text-label text-muted">From your notes</span>}
                  </span>
                  {/* Read out, not shown: the card is exactly the same height while it speaks, so the replies below never move (UX-20). The stop icon and colour show it. */}
                  {isSpeaking && <span className="sr-only">Speaking. Tap to stop.</span>}
                </Selectable>
              </li>
            );
          })}
          {Array.from({ length: Math.max(0, slots - replies.length) }, (_, i) => (
            <li key={`slot-${i}`} aria-hidden="true" className="min-h-16 max-sm:hidden sm:min-h-[4.5rem]" style={rowStyle} />
          ))}
        </ol>
      )}
      <ScanRegion group="replies" order={101}>
        {below}
      </ScanRegion>
    </section>
  );
});

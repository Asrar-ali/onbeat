"use client";

import { ArrowDown, Info, Microphone, SpeakerHigh, Stop } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Selectable, useScanRegion } from "@/harness/input/selectable";
import { CAPTION_SCALE, type CaptionSize } from "@/lib/settings";
import type { Turn } from "@/lib/types";
import { useAnnounce } from "./announcer";
import { primaryButton, quietButton, secondaryButton } from "./ui";

/** How close to the end of the list still counts as following the newest line. */
const NEAR_END_PX = 64;
/** Room left above their latest line when following stops short of the end to keep it in view. */
const FOLLOW_MARGIN_PX = 12;

interface Props {
  turns: Turn[];
  partnerName: string;
  /** What they have said so far in the turn they are still speaking. */
  partial?: string;
  /** The line being spoken now, and whether it is still waiting for the chosen voice. */
  speaking?: string | null;
  waiting?: boolean;
  /** Notes under your lines, by turn id. */
  lineNotes?: Record<string, string>;
  /** Your lines the device could not play, by turn id, and what Try again does with one. */
  notPlayed?: Record<string, true>;
  onTryAgain?: (turn: { id: string; text: string }) => void;
  onStop?: () => void;
  /** Clears the screen for the next conversation; asked about first. */
  onNewConversation?: () => void;
  /** Scales their captions and the text of your lines from their usual size (Settings). */
  captionSize?: CaptionSize;
}

/**
 * On a phone (under 640 px) the reply tray gives way before the thread does: the thread always keeps room for their newest line
 * (and a line typed on their phone, which has its own banner), so nothing above or below can cover it.
 */
function thinThreadClass(hasLines: boolean, banner: boolean): string {
  // Room for their newest line and what you said after it, as measured (--thread-need), never less than the floor and never more than about a third of the screen: a taller line scrolls inside.
  // On a tight screen (a small phone, the keyboard up) the tray keeps priority: its first reply and Speak must stay on screen (conversation-fit.spec), so the thread keeps its old, smaller cap there.
  // "Tight" is a screen under 43.75rem, not 700px: at larger text sizes the screen is short in rems, so the thread gives way sooner (UX2-F3).
  if (banner) return "max-sm:min-h-[min(34dvh,max(15rem,var(--thread-need,0px)))] max-sm:[html[data-tight]_&]:min-h-[min(34dvh,max(10rem,var(--thread-need,0px)))]";
  if (hasLines) return "max-sm:min-h-[min(38dvh,max(11rem,var(--thread-need,0px)))] max-sm:[html[data-tight]_&]:min-h-[min(16dvh,max(4.5rem,var(--thread-need,0px)))] max-sm:[html[data-large-text]_&]:min-h-[min(9dvh,4.5rem)]";
  return "max-sm:min-h-[11rem] max-sm:[html[data-tight]_&]:min-h-[4.5rem]";
}

export function Thread({ turns, partnerName, partial = "", speaking = null, waiting = false, lineNotes = {}, notPlayed = {}, onTryAgain, onStop, onNewConversation, captionSize = "m" }: Props) {
  const list = useRef<HTMLOListElement>(null);
  // Stop speaking, New conversation and Newest can be scanned and dwelt on like the rest.
  const region = useScanRegion<HTMLElement>("top", 50);
  const [confirming, setConfirming] = useState(false);
  const newButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  // Set by Cancel: the New conversation button gets focus back once it's shown again.
  const cancelled = useRef(false);
  const hasLines = turns.length > 0 || partial !== "";
  useEffect(() => {
    if (confirming) cancelButton.current?.focus();
    else if (cancelled.current) {
      cancelled.current = false;
      newButton.current?.focus();
    }
  }, [confirming]);

  // False once you scroll back to read an earlier line; true again near the end.
  const following = useRef(true);
  // Where following last scrolled to, so that scroll isn't mistaken for you scrolling back.
  const followedTo = useRef<number | null>(null);
  const [behind, setBehind] = useState(false);
  // Part of a line is cut off at the bottom of the list: it fades out there and the Newest button is offered, so nothing ends mid-word without a way on.
  const [clipped, setClipped] = useState(false);
  const measureClip = (el: HTMLOListElement) => setClipped(el.scrollHeight - el.scrollTop - el.clientHeight > 2);
  // Once the Newest button has been needed, a strip at the right of the thread stays clear for it (until you press it), so it never lies over a word and the lines do not re-wrap as it comes and goes.
  const [strip, setStrip] = useState(false);
  if (!strip && (behind || clipped) && hasLines) setStrip(true);
  else if (strip && !hasLines) setStrip(false);
  // A line typed on the other person's phone is pinned above the thread until it is seen: it must not wait out of sight.
  const announce = useAnnounce();
  const [gotIt, setGotIt] = useState<string | null>(null);
  const newest = turns.at(-1);
  const typedBanner = newest && newest.speaker === "partner" && newest.via !== undefined && newest.id !== gotIt ? newest : null;
  const bannerId = typedBanner?.id;
  const bannerText = typedBanner?.text;
  useEffect(() => {
    if (bannerId !== undefined && bannerText !== undefined) announce(`${partnerName} typed: ${bannerText}`, "typed-line");
  }, [bannerId, bannerText, partnerName, announce]);
  const onScroll = () => {
    const el = list.current;
    if (!el) return;
    const nearEnd = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_END_PX;
    following.current = nearEnd || (followedTo.current !== null && Math.abs(el.scrollTop - followedTo.current) <= 2);
    // Newest is offered whenever there is more below, including when following stopped short.
    setBehind(!nearEnd);
    measureClip(el);
  };
  /**
   * Scrolls to the newest line. Your first line after theirs never pushes theirs off the top: what
   * they said matters most, and Newest shows the rest. Once you say more, it follows to the end.
   * Scrolls only the list, never the page, and instantly, so reduced motion is respected.
   */
  const follow = (el: HTMLOListElement) => {
    // On a phone the thread asks for room for their newest line and what you said after it (see thinThreadClass): measured here, read by the CSS.
    const section = el.closest("section");
    const theirs = el.querySelectorAll<HTMLElement>("[data-theirs]");
    const latest = theirs[theirs.length - 1];
    const banner = section?.querySelector<HTMLElement>("[data-typed-banner]");
    const from = latest ? Array.prototype.indexOf.call(el.children, latest) : -1;
    let need = 24 + (banner ? banner.offsetHeight + 8 : 0);
    if (from >= 0) for (let i = from; i < el.children.length; i++) need += (el.children[i] as HTMLElement).offsetHeight + (i > from ? 16 : 0);
    section?.style.setProperty("--thread-need", `${need}px`);
    const theirTop = latest ? latest.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - FOLLOW_MARGIN_PX : 0;
    // Their line, when it is the newest, nothing of yours is after it and it is taller than the room there is, starts at the top: what they asked is read from its first word.
    // Once you have said something after it, the end is shown instead: what you just said is always on the screen, with as much of their line above it as fits.
    const alone = latest !== undefined && from === el.children.length - 1;
    const tooTall = alone && latest.offsetHeight > el.clientHeight - FOLLOW_MARGIN_PX;
    el.scrollTop = tooTall ? Math.min(el.scrollHeight, Math.max(0, theirTop)) : el.scrollHeight;
    followedTo.current = el.scrollTop;
  };
  // A cleared conversation starts again at the newest line, wherever you had scrolled to.
  const [hadLines, setHadLines] = useState(hasLines);
  if (hadLines !== hasLines) {
    setHadLines(hasLines);
    if (!hasLines) setBehind(false);
  }
  useEffect(() => {
    if (hasLines) return;
    following.current = true;
    followedTo.current = null;
  }, [hasLines]);
  // The newest of your lines with the text being spoken.
  const speakingId = speaking === null ? undefined : turns.findLast((t) => t.speaker === "user" && t.text === speaking)?.id;
  // The last line can grow when they carry it on after a pause, or when yours gains the Stop row or a note.
  const last = turns.at(-1);
  const lastText = last?.text;
  const lastSpeaking = last !== undefined && last.id === speakingId;
  const lastNote = last && lineNotes[last.id];
  // A new line from them is always brought into view, even if you had scrolled back to read: it is what you answer.
  const newestTheirs = turns.findLast((t) => t.speaker === "partner")?.id;
  const seenTheirs = useRef(newestTheirs);
  useEffect(() => {
    const el = list.current;
    if (seenTheirs.current !== newestTheirs) {
      seenTheirs.current = newestTheirs;
      if (newestTheirs !== undefined) {
        following.current = true;
      }
    }
    if (el && following.current) follow(el);
    if (el) measureClip(el);
  }, [turns.length, lastText, partial, lastSpeaking, waiting, lastNote, newestTheirs]);
  // The list shrinks when a phone keyboard opens: keep the newest line in view.
  useEffect(() => {
    const el = list.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (following.current) follow(el);
      measureClip(el);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasLines]);
  const toNewest = () => {
    const el = list.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    followedTo.current = el.scrollTop;
    following.current = true;
    setBehind(false);
    setClipped(false);
    setStrip(false);
  };

  return (
    <section
      ref={region}
      aria-labelledby="conversation-heading"
      // cap-theirs and cap-yours (globals.css) multiply their usual size by this.
      style={{ "--caption-scale": CAPTION_SCALE[captionSize] } as CSSProperties}
      className={`thread ${hasLines ? "" : "thread-empty"} -m-1.5 flex min-h-0 flex-1 short:min-h-[30vh] flex-col gap-3 overflow-hidden p-1.5 lg:min-w-0 ${thinThreadClass(hasLines, typedBanner !== null)}`}
    >
      {/* On phones (and on a phone on its side) only the heading is kept, for screen readers: New conversation is in the menu there. */}
      <div className="typing-hide flex shrink-0 flex-wrap items-center justify-between gap-3 max-sm:sr-only [html[data-side]_&]:sr-only">
        <h2 id="conversation-heading" className="text-label font-bold text-muted">
          Conversation
        </h2>
        {onNewConversation && hasLines && !confirming && (
          <button ref={newButton} type="button" className={`${quietButton} min-w-0 [overflow-wrap:anywhere]`} onClick={() => setConfirming(true)}>
            New conversation
          </button>
        )}
      </div>
      {confirming && hasLines && (
        <div className="flex flex-col gap-3">
          <p className="text-body font-bold break-words">Clear this conversation? It&apos;s only kept in this tab for 15 minutes, in case the page reloads.</p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className={primaryButton}
              onClick={() => {
                setConfirming(false);
                onNewConversation?.();
              }}
            >
              Clear
            </button>
            <button
              ref={cancelButton}
              type="button"
              className={secondaryButton}
              onClick={() => {
                cancelled.current = true;
                setConfirming(false);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {!hasLines ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-2 text-center">
          <Microphone aria-hidden="true" size={32} weight="bold" className="text-muted" />
          <p className="text-reply font-bold max-sm:text-card">Ready when you are</p>
          <p className="empty-hint max-w-[32rem] text-note text-muted max-sm:[@media(height<700px)]:hidden">
            Press <strong className="text-ink">Listen</strong> and their words show up here in large text, or tap <strong className="text-ink">They said</strong> to type them.
          </p>
        </div>
      ) : (
        <>
          <div className="relative flex min-h-0 flex-1 flex-col">
            {typedBanner && (
              <div data-typed-banner className="mb-2 flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-control border-2 border-partner bg-raised px-4 py-3">
                <p className="min-w-0 flex-1 text-body font-bold [overflow-wrap:anywhere]">
                  <span className="text-partner">{partnerName} typed:</span> {typedBanner.text}
                </p>
                <Selectable group="top" order={2} className={`${secondaryButton} shrink-0`} onSelect={() => setGotIt(typedBanner.id)}>
                  Got it
                </Selectable>
              </div>
            )}
            <ol
              ref={list}
              onScroll={onScroll}
              // A tab stop, so keyboard users can scroll back through earlier lines with the arrow keys.
              tabIndex={0}
              aria-label="Conversation lines"
              className={`flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain pl-1 pb-3 ${strip ? "pr-14 [html[data-large-text]_&]:pr-1" : "pr-1"} ${clipped ? "[mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)]" : ""}`}
            >
              {turns.map((t) =>
                t.speaker === "partner" ? (
                  <li key={t.id} data-theirs className="max-w-[92%] self-start border-l-4 border-partner pl-4">
                    <span className="block text-label font-bold text-partner">{t.via ?? partnerName}</span>
                    <span className="cap-theirs block font-medium [overflow-wrap:anywhere]">{t.text}</span>
                  </li>
                ) : (
                  <li key={t.id} className="flex max-w-[88%] flex-col items-end gap-1 self-end sm:max-w-[80%] lg:max-w-[72%]">
                    <div className="flex max-w-full min-w-0 flex-col gap-1 rounded-bubble rounded-br-md bg-bubble px-4 py-3 text-on-bubble shadow-lift">
                      <span className="flex flex-wrap items-center gap-2 text-label font-bold">
                        <span className="flex items-center gap-2 opacity-80">
                          {t.id === speakingId && <SpeakerHigh aria-hidden="true" size={16} weight="bold" />}
                          {t.id === speakingId ? (waiting ? "Getting your voice ready…" : "Speaking") : "You"}
                        </span>
                        {t.id === speakingId && onStop && (
                          // The top bar's Stop is the one a switch reaches first; two would make it a step further.
                          <Selectable
                            group="top"
                            order={1}
                            aria-label="Stop speaking"
                            onSelect={onStop}
                            className="ml-auto flex min-h-12 items-center gap-1 rounded-full border-2 border-on-bubble bg-cue px-4 text-label font-bold text-on-cue"
                          >
                            <Stop aria-hidden="true" size={14} weight="fill" />
                            Stop
                          </Selectable>
                        )}
                      </span>
                      <span className="cap-yours block [overflow-wrap:anywhere]">{t.text}</span>
                      {notPlayed[t.id] && (
                        <p role="status" className="flex flex-wrap items-center gap-2 border-t-2 border-on-bubble/30 pt-2 text-label font-bold">
                          <Info aria-hidden="true" size={16} />
                          Not played
                          <Selectable group="top" order={51} onSelect={() => onTryAgain?.({ id: t.id, text: t.text })} className="min-h-12 rounded-control border-2 border-ink bg-raised px-4 text-label font-bold text-ink">
                            Try again
                          </Selectable>
                        </p>
                      )}
                    </div>
                    {lineNotes[t.id] && (
                      <p className="flex items-center gap-1 text-label text-muted">
                        <Info aria-hidden="true" size={16} />
                        {lineNotes[t.id]}
                      </p>
                    )}
                  </li>
                ),
              )}
              {partial && (
                <li data-theirs className="max-w-[92%] self-start border-l-4 border-dashed border-partner pl-4">
                  <span className="block text-label font-bold text-partner">
                    {partnerName} <span className="font-medium text-muted">(still talking)</span>
                  </span>
                  <span className="cap-theirs block font-medium [overflow-wrap:anywhere]">{partial}…</span>
                </li>
              )}
            </ol>
            {/* A round button in the strip on the right that the list keeps clear once it has been needed (`strip`), so it never covers what they said or what you said. At larger text there is no strip to spare (the lines would be a few letters wide): it sits under the list instead. */}
            {(behind || clipped) && (
              <button
                type="button"
                onClick={toNewest}
                data-scan-part="Newest"
                aria-label="Newest"
                title="Newest"
                className="absolute right-1 bottom-2 grid size-12 [html[data-large-text]_&]:static [html[data-large-text]_&]:mt-2 [html[data-large-text]_&]:size-[48px] [html[data-large-text]_&]:shrink-0 [html[data-large-text]_&]:self-end place-items-center rounded-full border-2 border-ground bg-ink text-ground opacity-100 shadow-lift transition-opacity duration-150 starting:opacity-0"
              >
                <ArrowDown aria-hidden="true" size={22} weight="bold" />
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

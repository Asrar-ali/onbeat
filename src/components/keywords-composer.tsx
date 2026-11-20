"use client";

import { keywordsPausedMessage, pauseOf } from "@/lib/limit-wording";
import "@/lib/zod-client";
import { Check, ListChecks, SpeakerHigh, Sparkle } from "@phosphor-icons/react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import type { AbilityProfile } from "@/harness/ability/types";
import { ScanRegion, Selectable } from "@/harness/input/selectable";
import { appendLedger, hashText } from "@/harness/ledger/ledger";
import { KEYWORD_MAX_CHARS, KEYWORDS_MAX } from "@/harness/keywords/limits";
import type { KeywordsRequest } from "@/harness/keywords/protocol";
import { coreGroups, wordsFromLine, wordsFromNotes } from "@/harness/keywords/vocabulary";
import { LIMIT_MESSAGES, refusalOf } from "@/lib/limit-messages";
import type { KeyValue } from "@/lib/profiles/kv";
import type { Note } from "@/lib/types";
import { PictureCue } from "@/lib/pictures/picture-cue";
import { useAnnounce } from "./announcer";

interface Props {
  /** The Words toggle is on (see useWordsOpen). */
  open: boolean;
  /** How many times the toggle was pressed; a new press brings the picker into view. */
  presses?: number;
  /** Shows the Words toggle above the picker, for a screen with no room for it beside the type box. */
  onToggle?: () => void;
  /** Whose ledger the spoken lines go to; none (a demo) means nothing is written. */
  profileId: string | null;
  notes: readonly Note[];
  /** What the other person said last. */
  lastPartnerLine?: string;
  /** Says the line. Returns false when nothing is being said (no voice yet). `said` is called once the device has said it: only then is the ledger written. */
  onSpeak: (text: string, said?: () => void) => boolean | void;
  /** Where the ledger is kept; the profile database unless a test gives another. */
  kv?: KeyValue;
  pack?: string;
  /** False while off the record: lines are said, and nothing is written to the ledger. */
  record?: boolean;
}

type Status = "idle" | "loading" | "done" | "failed";

const NOTES_SENT = 8;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const NO_SENTENCES = "I could not make a safe sentence from these words. You can say them as they are.";
const FAILED = "Could not make sentences now. You can say your words as they are.";

/**
 * Whether the Words picker is open. Until the person decides, it follows their profile (open for
 * someone who reads key words), which may load after the screen does.
 */
export function useWordsOpen(reading: AbilityProfile["reading"]): { open: boolean; toggle: () => void; presses: number } {
  const [choice, setChoice] = useState<boolean | null>(null);
  const [presses, setPresses] = useState(0);
  const open = choice ?? reading === "keywords";
  return {
    open,
    toggle: () => {
      setChoice(!open);
      setPresses((n) => n + 1);
    },
    presses,
  };
}

/** The "Words" toggle, for the row beside the type box. `compact` is a square, so the type box keeps its width on phones. */
export function WordsToggle({ open, onToggle, compact = false, dense = false }: { open: boolean; onToggle: () => void; compact?: boolean; dense?: boolean }) {
  return (
    <Selectable
      group="composer"
      order={0}
      onSelect={onToggle}
      aria-pressed={open}
      // Focus stays where it is until the click lands, as for "They said".
      onMouseDown={(e) => e.preventDefault()}
      className={`flex ${dense ? "min-h-12" : "min-h-14"} shrink-0 items-center gap-2 rounded-control border-2 text-label font-bold transition-[border-color] duration-150 ${
        open ? "border-ink bg-ink text-ground" : "border-edge-strong bg-raised text-ink shadow-lift hover:border-ink"
      } ${compact ? "w-14 justify-center" : "px-4 max-[24rem]:px-2.5"}`}
    >
      <ListChecks aria-hidden="true" size={compact ? 22 : 18} weight="bold" />
      <span className={compact ? "sr-only" : undefined}>Words</span>
    </Selectable>
  );
}

/**
 * The Words picker, when it is on: choose or type one to four of your own words,
 * ask for sentences, tap one to say it. The words as they are can always be said. Chips come first,
 * then the sentences, then Speak, in the page and in the order a scanning switch steps through them.
 */
export function KeywordsComposer({ open, presses = 0, onToggle, profileId, notes, lastPartnerLine, onSpeak, kv, pack = "en", record = true }: Props) {
  const { mode, adaptation } = useCapacity();
  const announce = useAnnounce();
  const [picked, setPicked] = useState<string[]>([]);
  const [typed, setTyped] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [failure, setFailure] = useState(FAILED);
  const [sentences, setSentences] = useState<string[]>([]);
  const request = useRef<AbortController | null>(null);
  const hintId = useId();

  // Fixed groups keep each word in one place from one conversation to the next. What the other person just said
  // is its own short row above them.
  const groups = useMemo(() => {
    const out: { label: string; words: string[] }[] = [];
    const seen: string[] = [];
    const fresh = (words: string[]) => words.filter((w) => w.toLowerCase() !== "words" && !seen.some((x) => same(x, w)));
    const add = (label: string, words: string[]) => {
      const list = fresh(words);
      seen.push(...list);
      if (list.length) out.push({ label, words: list });
    };
    const core = coreGroups(pack);
    seen.push(...core.flatMap((g) => g.words));
    const fromLine = fresh(wordsFromLine(lastPartnerLine));
    seen.push(...fromLine);
    for (const g of core) out.push(g);
    if (fromLine.length) out.unshift({ label: "Their words", words: fromLine });
    // Names of the people and places in the person's notes, newest first, never their own (the "about me" note holds their name and condition).
    const own = notes.filter((n) => n.kind === "about-me").flatMap((n) => n.entities);
    add("Names", wordsFromNotes(notes.filter((n) => n.kind !== "about-me"), 8).filter((w) => !own.some((o) => same(o, w))).slice(0, 4));
    add("Words you typed", typed);
    return out;
  }, [notes, lastPartnerLine, pack, typed]);
  const chips = useMemo(() => groups.flatMap((g) => g.words), [groups]);

  useEffect(() => () => request.current?.abort(), []);

  // Opened by a press (not open from the start for someone who reads key words): bring the picker into view in a tray that scrolls.
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (presses > 0 && open) panel.current?.scrollIntoView?.({ block: "start" });
    // Only a new press: the picker coming open by itself must not move the tray.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presses]);
  // New sentences (or the words as they are) appear below the buttons: bring them into view too.
  const sentenceList = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (status === "done" || status === "failed") sentenceList.current?.scrollIntoView?.({ block: "nearest" });
  }, [status, sentences]);

  // The strip of actions sticks to the bottom of the tray. On a phone the type row is pinned there too, so it sits just above it.
  const strip = useRef<HTMLDivElement>(null);
  const [pinOffset, setPinOffset] = useState(0);
  // How much of the tray's bottom edge is covered by pinned bars: a chip scrolled into view (or focused) stops above them.
  const [covered, setCovered] = useState(0);
  useEffect(() => {
    if (!open || typeof ResizeObserver === "undefined") return;
    const bar = panel.current?.closest(".tray")?.querySelector<HTMLElement>("[data-tray-composer]");
    const measure = () => {
      let offset = 0;
      if (bar && panel.current && panel.current.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING && getComputedStyle(bar).position === "sticky") offset = bar.offsetHeight;
      setPinOffset(offset);
      setCovered(strip.current && getComputedStyle(strip.current).position === "sticky" ? offset + strip.current.offsetHeight + 8 : 0);
    };
    measure();
    const watch = new ResizeObserver(measure);
    if (bar) watch.observe(bar);
    if (strip.current) watch.observe(strip.current);
    return () => watch.disconnect();
  }, [open]);

  const full = picked.length >= KEYWORDS_MAX;
  const targetPx = adaptation.targetPx;
  const sized = { minHeight: targetPx };

  const reset = () => {
    request.current?.abort();
    setStatus("idle");
    setSentences([]);
  };

  const toggle = (word: string) => {
    reset();
    setPicked((p) => (p.some((w) => same(w, word)) ? p.filter((w) => !same(w, word)) : p.length < KEYWORDS_MAX ? [...p, word] : p));
  };

  const addTyped = () => {
    const word = draft.replace(/\s+/g, " ").trim().slice(0, KEYWORD_MAX_CHARS);
    if (!word || full) return;
    setDraft("");
    if (!chips.some((c) => same(c, word))) setTyped((t) => [...t, word]);
    if (!picked.some((w) => same(w, word))) {
      reset();
      setPicked((p) => [...p, chips.find((c) => same(c, word)) ?? word]);
    }
  };

  const say = (text: string, aiDrafted: boolean) => {
    // Only a line the device actually said goes in the ledger: the screen calls back once it has.
    const record_ = () => {
      if (!profileId || !record) return;
      void hashText(text)
        .then((textHash) => appendLedger(profileId, { at: Date.now(), kind: "spoken", how: "keywords", aiDrafted, textHash, text }, kv))
        .catch(() => {});
    };
    onSpeak(text, record_);
  };

  const asIs = picked.join(", ");

  const makeSentences = async () => {
    if (picked.length === 0) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setStatus("loading");
    setFailure(FAILED);
    setSentences([]);
    const body: KeywordsRequest = {
      keywords: picked,
      ...(lastPartnerLine?.trim() ? { lastPartnerLine: lastPartnerLine.trim().slice(-1000) } : {}),
      notes: [...notes]
        .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt)
        .slice(0, NOTES_SENT)
        .map((n) => ({ id: n.id.slice(0, 64), text: n.text.slice(0, 300) })),
      pack,
      mode,
    };
    try {
      const res = await fetch("/api/keywords", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) {
        const refusal = await refusalOf(res);
        const pause = await pauseOf(res);
        if (controller.signal.aborted) return;
        if (pause && pause.reason !== "busy") {
          const text = keywordsPausedMessage(pause.reason, pause.retryAfterMs);
          setStatus("failed");
          setFailure(text);
          announce(text, "keywords");
          return;
        }
        if (refusal === "daily_cap" || refusal === "paused") {
          setStatus("failed");
          setFailure(`${LIMIT_MESSAGES[refusal]} You can say your words as they are.`);
          announce(LIMIT_MESSAGES[refusal], "keywords");
          return;
        }
        throw new Error("failed");
      }
      const data = (await res.json()) as { sentences?: unknown };
      const list = Array.isArray(data.sentences) ? data.sentences.filter((s): s is string => typeof s === "string" && s.trim() !== "") : [];
      if (controller.signal.aborted) return;
      setSentences(list);
      setStatus("done");
      announce(list.length ? (list.length === 1 ? "1 sentence ready" : `${list.length} sentences ready`) : "No sentence could be made. You can say your words as they are.", "keywords");
    } catch {
      if (controller.signal.aborted) return;
      setStatus("failed");
      announce(FAILED, "keywords");
    }
  };

  const chipClass = (on: boolean) =>
    `flex scroll-mb-[var(--covered)] items-center gap-2 rounded-control border-2 px-4 text-body font-bold transition-[border-color,background-color] duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
      on ? "border-ink bg-ink text-ground" : "border-edge-strong bg-raised text-ink hover:border-ink"
    }`;
  const lineClass = "flex w-full items-center gap-3 rounded-card border-2 border-edge-strong bg-raised px-4 py-3 text-left text-reply font-bold text-ink shadow-lift hover:border-ink max-sm:text-body";

  return (
    // After the type box and Speak (composer 1 and 2); the controls keep the page order among themselves.
    <ScanRegion group="composer" order={3}>
      <div className="flex flex-col gap-3">
        {onToggle && (
          <div className="self-start">
            <WordsToggle open={open} onToggle={onToggle} />
          </div>
        )}
        {open && (
          <div ref={panel} role="group" aria-label="Your words" style={{ "--covered": `${covered}px` } as React.CSSProperties} className="flex flex-col gap-3 border-l-4 border-ink pl-3">
            {groups.map((g) => (
              <div key={g.label} data-scan-part={g.label} role="group" aria-labelledby={`${hintId}-${g.label.replace(/\W+/g, "-")}`} className="flex flex-col gap-1.5">
                <p id={`${hintId}-${g.label.replace(/\W+/g, "-")}`} className="text-label font-bold text-muted">
                  {g.label}
                </p>
                <div className="flex flex-wrap gap-2">
                  {g.words.map((word) => {
                    const on = picked.some((w) => same(w, word));
                    return (
                      <button key={word} type="button" aria-pressed={on} disabled={full && !on} onClick={() => toggle(word)} style={sized} className={chipClass(on)}>
                        {on && <Check aria-hidden="true" size={18} weight="bold" />}
                        <PictureCue text={word} />
                        {word}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                addTyped();
              }}
            >
              <input
                type="text"
                aria-label="Type a word"
                aria-describedby={full ? hintId : undefined}
                autoComplete="off"
                enterKeyHint="done"
                maxLength={KEYWORD_MAX_CHARS}
                placeholder="Type a word…"
                disabled={full}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                style={sized}
                className="min-w-0 flex-1 rounded-control border-2 border-muted bg-raised px-4 text-body text-ink placeholder:text-muted disabled:opacity-50"
              />
              <button type="submit" disabled={full || !draft.trim()} aria-label="Add word" style={sized} className={`${chipClass(false)} shrink-0`}>
                Add
              </button>
            </form>
            {full && (
              <p id={hintId} className="text-note text-ink">
                That is four words. Remove one to add another.
              </p>
            )}
            {/* Always in reach: the picker's actions stay at the bottom edge of the tray while the words scroll. */}
            <div ref={strip} style={{ bottom: pinOffset }} className="sticky z-[5] order-last flex flex-col gap-2 border-t-2 border-edge-strong bg-surface pb-2 pt-2 max-lg:shadow-[0_-6px_8px_-6px_rgba(0,0,0,0.18)]">
              <p aria-live="polite" className="sr-only">
                {picked.length ? `Your words: ${asIs}` : "Pick up to four words."}
              </p>
              <p aria-hidden="true" className="text-note text-ink max-sm:[@media(height<700px)]:hidden">
                {picked.length ? <>Your words: <span className="font-bold">{asIs}</span></> : "Pick up to four words."}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={picked.length === 0 || status === "loading"} onClick={() => void makeSentences()} style={sized} className={`${chipClass(false)} flex-1 justify-center whitespace-nowrap [html[data-large-text]_&]:whitespace-normal max-sm:[@media(height<700px)]:px-1.5 max-sm:[@media(height<700px)]:text-label max-sm:[@media(height<700px)]:[&>svg]:hidden`}>
                  <Sparkle aria-hidden="true" size={20} weight="bold" />
                  {status === "loading" ? "Making…" : "Make sentences"}
                </button>
                <button
                  type="button"
                  disabled={picked.length === 0}
                  onClick={() => say(asIs, false)}
                  style={sized}
                  className="flex flex-1 items-center justify-center gap-2 whitespace-nowrap [html[data-large-text]_&]:whitespace-normal max-sm:[@media(height<700px)]:px-1.5 max-sm:[@media(height<700px)]:text-label max-sm:[@media(height<700px)]:[&>svg]:hidden rounded-control border-2 border-ink bg-ink px-5 text-body font-bold text-ground disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <SpeakerHigh aria-hidden="true" size={22} weight="bold" />
                  Speak my words
                </button>
              </div>
            </div>
            {status === "done" && sentences.length === 0 && <p className="text-body text-ink">{NO_SENTENCES}</p>}
            {status === "failed" && <p className="text-body text-ink">{failure}</p>}
            {(sentences.length > 0 || status === "done" || status === "failed") && (
              <ol ref={sentenceList} aria-label="Sentences" className="flex scroll-mb-[var(--covered)] flex-col gap-3">
                {sentences.length > 0 ? (
                  sentences.map((s) => (
                    <li key={s}>
                      <button type="button" onClick={() => say(s, true)} style={sized} className={lineClass}>
                        <PictureCue text={s} line />
                        {s}
                      </button>
                    </li>
                  ))
                ) : (
                  // Nothing safe to offer: the words themselves, as one line the person can say.
                  <li>
                    <button type="button" onClick={() => say(asIs, false)} style={sized} className={lineClass}>
                      {asIs}
                    </button>
                  </li>
                )}
              </ol>
            )}
          </div>
        )}
      </div>
    </ScanRegion>
  );
}

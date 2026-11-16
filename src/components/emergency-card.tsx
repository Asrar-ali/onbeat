"use client";

import { PhoneCall, Siren } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { emergencyNumber } from "@/harness/emergency/numbers";
import { canSpeak, speakEmergency, stopEmergency } from "@/harness/emergency/speak";
import { telHref, type EmergencyCard } from "@/harness/emergency/store";
import { Selectable } from "@/harness/input/selectable";
import { useFirstSessions } from "@/lib/first-sessions";
import { Sheet } from "./sheet";
import { primaryButton, secondaryButton } from "./ui";

// The fill and its text are chosen together: 911 is the cue fill with its own text colour, a contact is the raised fill with ink.
const callBase = "flex min-h-16 items-center gap-3 rounded-control border-2 border-ink px-5 text-reply font-bold shadow-lift";
const callLink = `${callBase} bg-raised text-ink`;
const call911 = `${callBase} bg-cue text-on-cue relative overflow-hidden`;

/** How long "Press again to call" stays open. */
const CONFIRM_MS = 8000;

/**
 * The call link for the local emergency number. A call is the one thing here that cannot be undone, so one
 * press only asks: "Press again to call 911" for 8 seconds, and the second press calls. A tap, a click, a
 * switch and dwell all go through this. Scanning and dwell hold their own wait (data-scan-confirm) and mark
 * the second press as confirmed; anything else that happens in between cancels.
 */
export function CallEmergency({ number }: { number: string }) {
  const [asking, setAsking] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!asking) return;
    const cancel = (e: Event) => {
      if (e.target instanceof Node && link.current?.contains(e.target)) return;
      setAsking(false);
    };
    document.addEventListener("pointerdown", cancel, true);
    document.addEventListener("keydown", cancel, true);
    return () => {
      document.removeEventListener("pointerdown", cancel, true);
      document.removeEventListener("keydown", cancel, true);
    };
  }, [asking]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const ask = `Press again to call ${number}`;
  return (
    <a
      ref={link}
      href={telHref(number)}
      aria-label={asking ? ask : `Call ${number}`}
      data-scan-confirm={ask}
      onBlur={() => setAsking(false)}
      onClick={(e) => {
        const confirmed = e.currentTarget.dataset.confirmed === "1";
        clearTimeout(timer.current);
        if (confirmed || asking) {
          setAsking(false);
          return;
        }
        e.preventDefault();
        setAsking(true);
        timer.current = setTimeout(() => setAsking(false), CONFIRM_MS);
      }}
      className={call911}
    >
      <PhoneCall aria-hidden="true" size={28} weight="fill" />
      <span aria-live="polite">{asking ? ask : `Call ${number}`}</span>
      {asking && <ConfirmBar />}
    </a>
  );
}

/** A bar under the Press-again text that shrinks over the wait, so the time left is visible. */
function ConfirmBar() {
  const [shrunk, setShrunk] = useState(false);
  useEffect(() => {
    const f = requestAnimationFrame(() => setShrunk(true));
    return () => cancelAnimationFrame(f);
  }, []);
  return (
    <span
      aria-hidden="true"
      className="absolute inset-x-0 bottom-0 h-1.5 origin-left bg-on-cue transition-transform ease-linear motion-reduce:transition-none"
      style={{ transform: shrunk ? "scaleX(0)" : "scaleX(1)", transitionDuration: `${CONFIRM_MS}ms` }}
    />
  );
}

/** The device's language and region, e.g. "en-CA". */
function deviceLocale(): string {
  return typeof navigator === "undefined" ? "" : (navigator.language ?? "");
}

/**
 * The emergency button, always on the screen. One press says the stored message out loud in the device's
 * voice and opens a big card with the same words and a link to call the local emergency number and each
 * contact. It uses nothing from the network, so it works offline. The links only open the phone's dialler;
 * the person presses call.
 *
 * Switch scanning: the button is its own scan group, "Emergency", last in the cycle (see scan.ts). In auto
 * scan it needs a second press (see use-scanning.tsx); in step scan one press is enough. It is not a "stop"
 * control, which would make the Stop button in the Select bar press it.
 */
export function EmergencyButton({ card, locale, ready = true, onBeforeSpeak, className = "", labelled = false }: { card: EmergencyCard; locale?: string; ready?: boolean; onBeforeSpeak?: () => void; className?: string; labelled?: boolean | "always" }) {
  const [open, setOpen] = useState(false);
  const lang = locale ?? deviceLocale();
  const number = emergencyNumber(lang);
  const deviceCanSpeak = canSpeak();
  // The siren is named in words for the first few sessions, then it is the siren alone. Until the page has hydrated the word's room is kept (unseen), so the bar does not shift.
  const first = useFirstSessions(3);
  // "always": the word stays on the conversation screen's Emergency button at every session (UX2-F6); a bare siren is a guess.
  const showWord = labelled === "always" || (labelled && first !== false);

  const [stopped, setStopped] = useState(false);
  const say = () => {
    onBeforeSpeak?.();
    setStopped(false);
    speakEmergency(card.message, lang);
  };
  const stop = () => {
    stopEmergency();
    setStopped(true);
  };

  return (
    <>
      <Selectable
        group="emergency"
        order={0}
        // Not until the profile's own message has been read, so the default is never said over what the person wrote.
        disabled={!ready}
        onSelect={() => {
          setOpen(true);
          say();
        }}
        title="Emergency"
        data-emergency-word={showWord ? "" : undefined}
        className={`flex h-12 shrink-0 items-center justify-center gap-2 rounded-full border-2 border-ink bg-cue ${showWord ? "min-w-12 px-4 max-[24rem]:group-has-[[data-scan-priority=stop]]/row:size-12 max-[24rem]:group-has-[[data-scan-priority=stop]]/row:px-0" : "size-12"} text-on-cue shadow-lift active:translate-y-px disabled:opacity-60 ${className}`}
      >
        {/* The top bar has to stay one row, so the button is the siren alone; its name is there for everyone who reads it. */}
        <Siren aria-hidden="true" size={24} weight="fill" />
        <span className={showWord ? `text-label font-bold max-[24rem]:group-has-[[data-scan-priority=stop]]/row:sr-only ${first === null && labelled !== "always" ? "text-transparent" : ""}` : "sr-only"}>Emergency</span>
      </Selectable>
      <Sheet
        open={open}
        onClose={() => {
          stop();
          setStopped(false);
          setOpen(false);
        }}
        title="Emergency"
        closeLabel="Close emergency card"
        headerClose={false}
      >
        <p className="text-caption font-bold break-words">{card.message}</p>
        {!deviceCanSpeak && <p className="text-body font-bold">This device can&apos;t speak. Show this screen.</p>}
        {/* Stop speaking first, then Close: a switch starts on the first control and reaches the second in one step. */}
        <div className="grid grid-cols-2 gap-3">
          {deviceCanSpeak && (
            <button type="button" onClick={stop} className={`${primaryButton} min-h-14`}>
              Stop speaking
            </button>
          )}
          <button type="button" onClick={() => setOpen(false)} className={`${secondaryButton} order-last col-span-2 min-h-14`}>
            Close
          </button>
          {stopped && (
            <p aria-live="polite" className="order-last col-span-2 text-center text-body font-bold">
              Stopped
            </p>
          )}
          {deviceCanSpeak && (
            <button type="button" onClick={say} className={`${secondaryButton} min-h-14`}>
              Say it again
            </button>
          )}
        </div>
        <nav aria-label="Call for help" className="contents">
          {/* Stays at the bottom of the screen while the card scrolls, so at large text the call is never below the fold. */}
          <div className="sticky bottom-0 z-10 flex flex-col bg-surface py-2">
            <CallEmergency number={number} />
          </div>
          {card.contacts.map((c) => (
            <a key={`${c.name}:${c.phone}`} href={telHref(c.phone)} aria-label={`Call ${c.name}`} className={callLink}>
              <PhoneCall aria-hidden="true" size={28} />
              <span className="flex min-w-0 flex-col">
                <span>{c.name}</span>
                <span className="text-body font-normal break-words">{c.phone}</span>
              </span>
            </a>
          ))}
        </nav>
      </Sheet>
    </>
  );
}

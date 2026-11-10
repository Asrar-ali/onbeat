"use client";

import { PhoneCall, Siren } from "@phosphor-icons/react";
import { useState } from "react";
import { emergencyNumber } from "@/harness/emergency/numbers";
import { canSpeak, speakEmergency, stopEmergency } from "@/harness/emergency/speak";
import { telHref, type EmergencyCard } from "@/harness/emergency/store";
import { Selectable } from "@/harness/input/selectable";
import { useFirstSessions } from "@/lib/first-sessions";
import { Sheet } from "./sheet";
import { primaryButton, secondaryButton } from "./ui";

const callLink =
  "flex min-h-16 items-center gap-3 rounded-control border-2 border-ink bg-raised px-5 text-reply font-bold shadow-lift";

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
export function EmergencyButton({ card, locale, ready = true, onBeforeSpeak, className = "", labelled = false }: { card: EmergencyCard; locale?: string; ready?: boolean; onBeforeSpeak?: () => void; className?: string; labelled?: boolean }) {
  const [open, setOpen] = useState(false);
  const lang = locale ?? deviceLocale();
  const number = emergencyNumber(lang);
  const deviceCanSpeak = canSpeak();
  // The siren is named in words for the first few sessions, then it is the siren alone. Until the page has hydrated the word's room is kept (unseen), so the bar does not shift.
  const first = useFirstSessions(3);
  const showWord = labelled && first !== false;

  const say = () => {
    onBeforeSpeak?.();
    speakEmergency(card.message, lang);
  };
  const stop = () => {
    stopEmergency();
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
        className={`flex h-12 shrink-0 items-center justify-center gap-2 rounded-full border-2 border-ink bg-cue ${showWord ? "min-w-12 px-4 max-sm:group-has-[[data-scan-priority=stop]]/row:size-12 max-sm:group-has-[[data-scan-priority=stop]]/row:px-0" : "size-12"} text-on-cue shadow-lift active:translate-y-px disabled:opacity-60 ${className}`}
      >
        {/* The top bar has to stay one row, so the button is the siren alone; its name is there for everyone who reads it. */}
        <Siren aria-hidden="true" size={24} weight="fill" />
        <span className={showWord ? `text-label font-bold max-sm:group-has-[[data-scan-priority=stop]]/row:sr-only ${first === null ? "text-transparent" : ""}` : "sr-only"}>Emergency</span>
      </Selectable>
      <Sheet
        open={open}
        onClose={() => {
          stop();
          setOpen(false);
        }}
        title="Emergency"
        closeLabel="Close emergency card"
        closeScansLast
      >
        <p className="text-caption font-bold break-words">{card.message}</p>
        {!deviceCanSpeak && <p className="text-body font-bold">This device can&apos;t speak. Show this screen.</p>}
        {/* Stop speaking first, then Close: a switch starts on the first control and reaches the second in one step. */}
        <div className="flex flex-wrap gap-3">
          {deviceCanSpeak && (
            <button type="button" onClick={stop} className={`${primaryButton} min-h-14`}>
              Stop speaking
            </button>
          )}
          <button type="button" onClick={() => setOpen(false)} className={`${secondaryButton} min-h-14`}>
            Close
          </button>
          {deviceCanSpeak && (
            <button type="button" onClick={say} className={`${secondaryButton} min-h-14`}>
              Say it again
            </button>
          )}
        </div>
        <nav aria-label="Call for help" className="flex flex-col gap-3">
          <a href={telHref(number)} aria-label={`Call ${number}`} className={`${callLink} bg-cue text-on-cue`}>
            <PhoneCall aria-hidden="true" size={28} weight="fill" />
            Call {number}
          </a>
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

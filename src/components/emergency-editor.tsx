"use client";

import { useEffect, useState } from "react";
import { canSpeak, speakEmergency, stopEmergency } from "@/harness/emergency/speak";
import { CONTACTS_MAX, MESSAGE_MAX, isPhone, normalizeEmergency, type EmergencyCard } from "@/harness/emergency/store";
import { fieldLabel, hint, primaryButton, secondaryButton, textArea, textField } from "./ui";

interface Row {
  name: string;
  phone: string;
}

/**
 * Where the person writes what their emergency button says and who it offers to call. It is kept on
 * this device, per profile, and used with no network.
 */
export function EmergencyEditor({ card, onSave }: { card: EmergencyCard; onSave: (card: EmergencyCard) => void }) {
  const [message, setMessage] = useState(card.message);
  const [rows, setRows] = useState<Row[]>(card.contacts);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [checking, setChecking] = useState(false);
  const [showing, setShowing] = useState(false);
  // Leaving the page ends a check, so the message is never left running behind another screen.
  useEffect(() => () => stopEmergency(), []);

  /** Says the message once, as it will sound, with none of the card: nothing opens and nothing is called. */
  const check = () => {
    setChecking(speakEmergency(message, typeof navigator === "undefined" ? "" : (navigator.language ?? ""), () => setChecking(false)));
  };

  const change = (next: () => void) => {
    next();
    setSaved(false);
    setError(null);
  };
  const update = (i: number, patch: Partial<Row>) => change(() => setRows((all) => all.map((r, j) => (j === i ? { ...r, ...patch } : r))));

  const save = () => {
    // A row with nothing in it is just skipped.
    const filled = rows.filter((r) => r.name.trim() || r.phone.trim());
    const bad = filled.find((r) => !isPhone(r.phone.trim()));
    if (bad) {
      setError(`Check the phone number for ${bad.name.trim() || "the contact"}.`);
      setSaved(false);
      return;
    }
    const next = normalizeEmergency({ message, contacts: filled });
    setMessage(next.message);
    setRows(next.contacts);
    onSave(next);
    setSaved(true);
  };

  return (
    <section aria-labelledby="emergency-heading" className="flex flex-col gap-4">
      <h2 id="emergency-heading" className="text-label font-bold">
        Emergency card
      </h2>
      <div className="flex flex-col gap-1">
        <label htmlFor="emergency-message" className={fieldLabel}>
          Emergency message
        </label>
        <textarea
          id="emergency-message"
          className={textArea}
          value={message}
          maxLength={MESSAGE_MAX}
          onChange={(e) => change(() => setMessage(e.target.value))}
          aria-describedby="emergency-hint"
        />
        <p id="emergency-hint" className={hint}>
          The Emergency button always shows on the screen. When you press it, this is spoken in your device&apos;s voice, with or without the internet. It also offers to call your local emergency number and the people below. It stays on this device.
        </p>
      </div>
      {canSpeak() && (
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              aria-expanded={showing}
              aria-controls={showing ? "emergency-check" : undefined}
              disabled={!message.trim()}
              // Showing it never speaks: the message is read on the screen first, and said only when "Say it" is pressed.
              onClick={() => {
                if (showing) {
                  stopEmergency();
                  setChecking(false);
                }
                setShowing(!showing);
              }}
              className={secondaryButton}
            >
              Check my emergency message
            </button>
            {showing && !checking && (
              <button type="button" onClick={check} className={secondaryButton}>
                Say it
              </button>
            )}
            {checking && (
              <button
                type="button"
                // First in the scan while it speaks, wherever it sits on the page.
                data-scan-order={-1}
                onClick={() => {
                  stopEmergency();
                  setChecking(false);
                }}
                className={secondaryButton}
              >
                Stop speaking
              </button>
            )}
          </div>
          {showing && (
            <p id="emergency-check" className="text-body font-bold break-words">
              {message}
            </p>
          )}
          <p className={hint}>Shows what it will say. “Say it” speaks it once so you can hear it. It does not open the card or call anyone.</p>
        </div>
      )}
      <div className="flex flex-col gap-3">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-label text-muted">
              Name
              <input aria-label={`Contact ${i + 1} name`} className={textField} value={r.name} maxLength={60} onChange={(e) => update(i, { name: e.target.value })} />
            </label>
            <label className="flex min-w-0 flex-1 basis-40 flex-col gap-1 text-label text-muted">
              Phone
              <input aria-label={`Contact ${i + 1} phone`} className={textField} type="tel" inputMode="tel" value={r.phone} maxLength={30} onChange={(e) => update(i, { phone: e.target.value })} />
            </label>
            <button type="button" onClick={() => change(() => setRows((all) => all.filter((_, j) => j !== i)))} aria-label={`Remove ${r.name.trim() || `contact ${i + 1}`}`} className={secondaryButton}>
              Remove
            </button>
          </div>
        ))}
        <button type="button" disabled={rows.length >= CONTACTS_MAX} onClick={() => change(() => setRows((all) => [...all, { name: "", phone: "" }]))} className={`${secondaryButton} self-start`}>
          Add a contact
        </button>
      </div>
      {error && (
        <p role="alert" className="text-label font-bold">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} className={primaryButton}>
          Save emergency card
        </button>
        <p role="status" className="text-label text-muted">
          {saved ? "Saved." : ""}
        </p>
      </div>
    </section>
  );
}

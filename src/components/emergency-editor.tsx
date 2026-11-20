"use client";

import { WarningCircle } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { canSpeak, speakEmergency, stopEmergency } from "@/harness/emergency/speak";
import { CONTACTS_MAX, MESSAGE_MAX, isPhone, normalizeEmergency, type EmergencyCard } from "@/harness/emergency/store";
import { fieldLabel, hint, primaryButton, secondaryButton, textArea, textField } from "./ui";

interface Row {
  name: string;
  phone: string;
}

/** How long "Removed. Undo" stays. */
const UNDO_MS = 6000;

/**
 * Where the person writes what their emergency button says and who it offers to call. It is kept on
 * this device, per profile, and used with no network. `bare`: Settings already shows the "Emergency card" heading above it.
 */
export function EmergencyEditor({ card, onSave, bare = false }: { card: EmergencyCard; onSave: (card: EmergencyCard) => void; bare?: boolean }) {
  const [message, setMessage] = useState(card.message);
  const [rows, setRows] = useState<Row[]>(card.contacts);
  const [error, setError] = useState<{ row: number; text: string } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [removed, setRemoved] = useState<{ row: Row; at: number; name: string } | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [checking, setChecking] = useState(false);
  const [showing, setShowing] = useState(false);
  // Leaving the page ends a check, so the message is never left running behind another screen.
  useEffect(
    () => () => {
      stopEmergency();
      clearTimeout(undoTimer.current);
    },
    [],
  );

  /** Says the message once, as it will sound, with none of the card: nothing opens and nothing is called. */
  const check = () => {
    setChecking(speakEmergency(message, typeof navigator === "undefined" ? "" : (navigator.language ?? ""), () => setChecking(false)));
  };

  const change = (next: () => void) => {
    next();
    setSaved(null);
    setDirty(true);
    setError(null);
  };
  const update = (i: number, patch: Partial<Row>) => change(() => setRows((all) => all.map((r, j) => (j === i ? { ...r, ...patch } : r))));

  const remove = (i: number) => {
    const row = rows[i];
    change(() => setRows((all) => all.filter((_, j) => j !== i)));
    clearTimeout(undoTimer.current);
    setRemoved({ row, at: i, name: row.name.trim() || `contact ${i + 1}` });
    undoTimer.current = setTimeout(() => setRemoved(null), UNDO_MS);
  };
  const undo = () => {
    if (!removed) return;
    const { row, at } = removed;
    change(() => setRows((all) => [...all.slice(0, at), row, ...all.slice(at)]));
    clearTimeout(undoTimer.current);
    setRemoved(null);
  };

  const save = () => {
    // A row with nothing in it is just skipped.
    const filled = rows.filter((r) => r.name.trim() || r.phone.trim());
    const badAt = filled.findIndex((r) => !isPhone(r.phone.trim()));
    if (badAt >= 0) {
      const bad = filled[badAt];
      const at = rows.indexOf(bad);
      setError({ row: at, text: `Check the phone number for ${bad.name.trim() || "the contact"}.` });
      setSaved(null);
      // The mistake is in a field, so the cursor goes there.
      requestAnimationFrame(() => document.getElementById(`emergency-contact-${at}-phone`)?.focus());
      return;
    }
    const wasEmpty = !message.trim();
    const next = normalizeEmergency({ message, contacts: filled });
    setMessage(next.message);
    setRows(next.contacts);
    onSave(next);
    setDirty(false);
    setRemoved(null);
    setSaved(wasEmpty ? "Saved. The empty message was replaced with the standard one." : "Saved.");
  };

  const Wrap = bare ? "div" : "section";
  return (
    <Wrap {...(bare ? {} : { "aria-labelledby": "emergency-heading" })} className="flex flex-col gap-4">
      {!bare && (
        <h2 id="emergency-heading" className="text-section font-bold">
          Emergency card
        </h2>
      )}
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
          The Emergency button always shows on the screen. When you press it, this is spoken in your device&apos;s voice, with or without the internet. It also offers to call the emergency number for your device&apos;s region (911 in Canada and the US) and the people below. It stays on this device.
        </p>
      </div>
      {canSpeak() && (
        <div className="flex flex-col gap-2">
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
              className={`${secondaryButton} ${showing ? "border-ink bg-ink text-ground" : ""}`}
            >
              Check my emergency message
            </button>
            {/* Always here, so the row does not jump when the message is shown. */}
            {!checking && (
              <button type="button" disabled={!message.trim()} onClick={check} className={secondaryButton}>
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
          <div key={i} className="flex flex-col gap-2 rounded-card border-2 border-edge p-3">
            <div className="flex flex-wrap items-end gap-2">
              <label className={`flex min-w-0 flex-1 basis-40 flex-col gap-1 ${fieldLabel}`}>
                Name
                <input aria-label={`Contact ${i + 1} name`} className={`${textField} font-normal`} value={r.name} maxLength={60} onChange={(e) => update(i, { name: e.target.value })} />
              </label>
              <label className={`flex min-w-0 flex-1 basis-40 flex-col gap-1 ${fieldLabel}`}>
                Phone
                <input
                  id={`emergency-contact-${i}-phone`}
                  aria-label={`Contact ${i + 1} phone`}
                  aria-invalid={error?.row === i || undefined}
                  aria-describedby={error?.row === i ? `emergency-contact-${i}-error` : undefined}
                  className={`${textField} font-normal ${error?.row === i ? "border-danger" : ""}`}
                  type="tel"
                  inputMode="tel"
                  value={r.phone}
                  maxLength={30}
                  onChange={(e) => update(i, { phone: e.target.value })}
                />
              </label>
            </div>
            {error?.row === i && (
              <p id={`emergency-contact-${i}-error`} role="alert" className="flex items-center gap-2 text-label font-bold text-danger">
                <WarningCircle aria-hidden="true" size={22} weight="fill" className="shrink-0" />
                {error.text}
              </p>
            )}
            <button type="button" onClick={() => remove(i)} aria-label={`Remove ${r.name.trim() || `contact ${i + 1}`}`} className="min-h-12 self-start rounded-control px-2 text-label font-bold underline underline-offset-4">
              Remove
            </button>
          </div>
        ))}
        {removed && (
          <p role="status" className="flex flex-wrap items-center gap-3 text-label font-bold">
            Removed {removed.name}.
            <button type="button" onClick={undo} className="min-h-12 rounded-control px-2 underline underline-offset-4">
              Undo
            </button>
          </p>
        )}
        <button type="button" disabled={rows.length >= CONTACTS_MAX} onClick={() => change(() => setRows((all) => [...all, { name: "", phone: "" }]))} className={`${secondaryButton} self-start`}>
          Add a contact
        </button>
        {rows.length >= CONTACTS_MAX && <p className={hint}>You can add up to {CONTACTS_MAX}.</p>}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} className={primaryButton}>
          Save emergency card
        </button>
        <p role="status" className="text-note font-bold">
          {saved ?? (dirty ? "Not saved yet." : "")}
        </p>
      </div>
    </Wrap>
  );
}

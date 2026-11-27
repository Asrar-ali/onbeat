"use client";

import { useId, useState } from "react";
import { hasName, NOTE_MAX, type DraftNote } from "@/lib/profiles/notes";
import type { NoteKind } from "@/lib/types";
import { fieldLabel, hint, primaryButton, secondaryButton, textArea, textField } from "./ui";

export const KIND_LABELS: Record<NoteKind, { group: string; add: string; text: string }> = {
  "about-me": { group: "About you", add: "Add something about you", text: "About you" },
  person: { group: "People", add: "Add a person", text: "Who they are to you" },
  place: { group: "Places", add: "Add a place", text: "A few words about it" },
  routine: { group: "Routines", add: "Add a routine", text: "Routine" },
  preference: { group: "Likes and dislikes", add: "Add a like or dislike", text: "Like or dislike" },
  // Made from a finished conversation; never added by hand.
  episode: { group: "Conversations", add: "", text: "What you said" },
};

const NAME_MAX = 40;

/** Fills "My wife." when empty; adds "My doctor." after what is there; does nothing if it is already said. */
export function addRelation(text: string, relation: string): string {
  const phrase = `My ${relation.toLowerCase()}.`;
  const t = text.trim();
  if (t.toLowerCase().includes(phrase.toLowerCase())) return text;
  if (!t) return phrase;
  return `${t}${/[.!?]$/.test(t) ? "" : "."} ${phrase}`;
}

interface Props {
  kind: NoteKind;
  initial?: { name: string; text: string };
  submitLabel: string;
  onSave: (draft: DraftNote) => void;
  onCancel?: () => void;
  /** Prefix for field ids, so two forms on one screen stay apart. */
  idPrefix?: string;
  autoFocus?: boolean;
  /** One-tap answers for the "who they are" field (people only). */
  relationChips?: readonly string[];
}

export function NoteForm({ kind, initial, submitLabel, onSave, onCancel, idPrefix, autoFocus, relationChips }: Props) {
  const generated = useId();
  const id = idPrefix ?? generated;
  const [name, setName] = useState(initial?.name ?? "");
  const [text, setText] = useState(initial?.text ?? "");
  const named = hasName(kind);
  // A person or place note is stored as "Name: description", so the name uses part of the limit.
  const limit = NOTE_MAX - (named && name.trim() ? name.trim().length + 2 : 0);
  const left = limit - text.length;
  const filled = named ? name.trim() !== "" : text.trim() !== "";
  const ready = filled && left >= 0;
  const nameLeft = NAME_MAX - name.length;

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        onSave(named ? { kind, name: name.trim(), text: text.trim() } : { kind, text: text.trim() });
        if (!initial) {
          setName("");
          setText("");
        }
      }}
    >
      {named && (
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-name`} className={fieldLabel}>
            Name
          </label>
          <input
            id={`${id}-name`}
            type="text"
            autoComplete="off"
            maxLength={NAME_MAX}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-describedby={`${id}-name-count`}
            autoFocus={autoFocus}
            className={textField}
          />
          {/* A long name is clipped by the box, so say how much room is left once it gets long. */}
          <p id={`${id}-name-count`} className={nameLeft <= 12 ? hint : "sr-only"}>
            {nameLeft} characters left
          </p>
        </div>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-text`} className={fieldLabel}>
          {KIND_LABELS[kind].text}
        </label>
        {/* No maxLength: a paste is never silently cut. Past the limit the count says so and Add stays off. */}
        <textarea id={`${id}-text`} rows={3} value={text} onChange={(e) => setText(e.target.value)} aria-describedby={`${id}-count`} autoFocus={autoFocus && !named} className={textArea} />
        {named && relationChips && (
          <div role="group" aria-label="Who are they to you?" className="flex flex-wrap gap-2 pt-1">
            {relationChips.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setText((t) => addRelation(t, r))}
                className="press min-h-12 rounded-full border-2 border-edge-strong bg-raised px-4 text-body font-bold hover:border-ink"
              >
                {r}
              </button>
            ))}
          </div>
        )}
        <p id={`${id}-count`} className={left < 0 ? "text-note font-bold text-danger" : left <= 20 ? "text-note font-bold" : hint}>
          {left >= 0 ? `${left} characters left` : `${-left} characters too long. Cut some words to add it.`}
        </p>
      </div>
      {!filled && (
        <p id={`${id}-why`} className={hint}>
          {named ? "Type a name to continue." : "Type some words to continue."}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={!ready} aria-describedby={!filled ? `${id}-why` : undefined} className={primaryButton}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className={secondaryButton}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

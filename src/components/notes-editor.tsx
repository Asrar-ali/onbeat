"use client";

import { useEffect, useRef, useState } from "react";
import type { DocumentResult } from "@/lib/profiles/document-client";
import { buildNote, displayText, noteFields } from "@/lib/profiles/notes";
import type { Note, NoteKind, Phrase } from "@/lib/types";
import { DocumentImport } from "./document-import";
import { KIND_LABELS, NoteForm } from "./note-form";
import { QuickPhrasesEditor, type PhraseTie } from "./quick-phrases-editor";
import { ScreenHeader } from "./screen-header";
import { dangerButton, dangerQuietButton, hint, primaryButton, screenCard, secondaryButton } from "./ui";

const ORDER: NoteKind[] = ["about-me", "person", "place", "routine", "preference", "episode"];

/** A long note is shortened in a question, so the question stays a few lines. */
const short = (t: string) => (t.length > 60 ? `${t.slice(0, 57).trimEnd()}...` : t);

interface Props {
  notes: Note[];
  onSave: (note: Note) => void;
  onRemove: (id: string) => void;
  onDone: () => void;
  readDocument?: (file: File) => Promise<DocumentResult>;
  phrases?: Phrase[];
  onAddPhrase?: (text: string, tie: PhraseTie) => Promise<boolean>;
  onUpdatePhrase?: (id: string, text: string, tie: PhraseTie) => Promise<boolean>;
  onRemovePhrase?: (id: string) => void;
}

/** Where the last change is told: a group's kind, "document", or "top" when the group is gone. */
type Said = { where: string; text: string };

export function NotesEditor({ notes, onSave, onRemove, onDone, readDocument, phrases, onAddPhrase, onUpdatePhrase, onRemovePhrase }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<NoteKind | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  // A review of document notes is open: the page-level exits wait, so Done is never tapped for Keep.
  const [reviewing, setReviewing] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  // Forms and rows come and go; after each change focus goes back to the control that started it.
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => headingRef.current?.focus(), []);
  useEffect(() => {
    if (focus) document.getElementById(focus.id)?.focus();
  }, [focus]);

  const refocus = (id: string) => setFocus((f) => ({ id, n: (f?.n ?? 0) + 1 }));
  const addId = (kind: NoteKind) => `notes-add-${kind}`;
  const statusFor = (where: string) => (
    <p id={`notes-status-${where}`} role="status" tabIndex={-1} className={said?.where === where ? "text-body font-bold outline-none" : "sr-only"}>
      {said?.where === where ? said.text : ""}
    </p>
  );

  return (
    <section aria-labelledby="notes-heading" className={`${screenCard} flex max-w-3xl flex-col gap-6`}>
      <div className="flex flex-col gap-2">
        <ScreenHeader id="notes-heading" title="Your notes" headingRef={headingRef}>
          {!reviewing && (
            <button type="button" onClick={onDone} className={secondaryButton}>
              Close
            </button>
          )}
        </ScreenHeader>
        <p className="max-w-[60ch] text-body text-muted">Replies use a few of your notes. Notes stay on this device.</p>
        {statusFor("top")}
      </div>

      {ORDER.map((kind) => {
        const group = notes.filter((n) => n.kind === kind).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
        // Conversation notes are made by keeping a suggestion, so there is nothing to add by hand, and none to list until one is kept.
        const made = kind === "episode";
        if (made && group.length === 0) return null;
        return (
          <section key={kind} aria-labelledby={`notes-group-${kind}`} className="flex flex-col gap-3 border-t-2 border-ink/15 pt-4">
            <h3 id={`notes-group-${kind}`} tabIndex={made ? -1 : undefined} className="text-reply font-bold">
              {KIND_LABELS[kind].group}
            </h3>
            {statusFor(kind)}
            {made && <p className={hint}>Notes you kept from finished conversations. They are not sent with every reply.</p>}
            {group.length > 0 && (
              <ul className="flex flex-col gap-3">
                {group.map((note) => (
                  <li key={note.id} className="flex flex-col gap-2 rounded-control border-2 border-ink/15 bg-surface px-4 py-3">
                    {editing === note.id ? (
                      <NoteForm
                        kind={note.kind}
                        initial={noteFields(note)}
                        submitLabel="Save"
                        autoFocus
                        onSave={(draft) => {
                          onSave(buildNote(draft, { id: note.id, pinned: note.pinned, now: Date.now() }));
                          setEditing(null);
                          setSaid({ where: kind, text: "Note saved." });
                          refocus(`notes-edit-${note.id}`);
                        }}
                        onCancel={() => {
                          setEditing(null);
                          refocus(`notes-edit-${note.id}`);
                        }}
                      />
                    ) : (
                      <>
                        <p className="text-body break-words">{displayText(note)}</p>
                        {note.pinned && <p className={hint}>Sent with every reply</p>}
                        {confirming === note.id ? (
                          <div className="flex flex-col gap-3">
                            <p className="text-body font-bold break-words">{`Delete "${short(displayText(note))}"? This can't be undone.`}</p>
                            <div className="grid grid-cols-2 gap-3">
                              <button
                                type="button"
                                autoFocus
                                className={secondaryButton}
                                onClick={() => {
                                  setConfirming(null);
                                  refocus(`notes-delete-${note.id}`);
                                }}
                              >
                                Keep
                              </button>
                              <button
                                type="button"
                                className={dangerButton}
                                onClick={() => {
                                  setConfirming(null);
                                  onRemove(note.id);
                                  setSaid({ where: group.length > 1 ? kind : "top", text: "Note deleted." });
                                  // The group goes with its last note; the heading is the next sensible place.
                                  refocus(!made ? addId(kind) : group.length > 1 ? `notes-group-${kind}` : "notes-heading");
                                }}
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            {!made && (
                              <button
                                id={`notes-edit-${note.id}`}
                                type="button"
                                aria-label={`Edit: ${displayText(note)}`}
                                className={secondaryButton}
                                onClick={() => {
                                  setEditing(note.id);
                                  setConfirming(null);
                                }}
                              >
                                Edit
                              </button>
                            )}
                            {/* Delete sits on its own side and looks different, so a shaky tap on Edit never lands on it. */}
                            <button
                              id={`notes-delete-${note.id}`}
                              type="button"
                              aria-label={`Delete: ${displayText(note)}`}
                              className={`${dangerQuietButton} ml-auto`}
                              onClick={() => setConfirming(note.id)}
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {made ? null : adding === kind ? (
              <NoteForm
                kind={kind}
                submitLabel="Add"
                autoFocus
                onSave={(draft) => {
                  onSave(buildNote(draft, { now: Date.now() }));
                  setAdding(null);
                  setSaid({ where: kind, text: "Note added." });
                  refocus(addId(kind));
                }}
                onCancel={() => {
                  setAdding(null);
                  refocus(addId(kind));
                }}
              />
            ) : (
              <button id={addId(kind)} type="button" className={`${secondaryButton} self-start`} onClick={() => setAdding(kind)}>
                {KIND_LABELS[kind].add}
              </button>
            )}
          </section>
        );
      })}

      {phrases && onAddPhrase && onUpdatePhrase && onRemovePhrase && (
        <QuickPhrasesEditor
          phrases={phrases}
          people={notes.filter((n) => n.kind === "person")}
          places={notes.filter((n) => n.kind === "place")}
          onAdd={onAddPhrase}
          onUpdate={onUpdatePhrase}
          onRemove={onRemovePhrase}
        />
      )}

      <section aria-labelledby="notes-document" className="flex flex-col gap-3 border-t-2 border-ink/15 pt-4">
        <h3 id="notes-document" className="text-reply font-bold">
          From a document
        </h3>
        {statusFor("document")}
        {importing ? (
          <DocumentImport
            readDocument={readDocument}
            onReviewing={setReviewing}
            onSave={(drafts) => {
              const now = Date.now();
              for (const d of drafts) onSave(buildNote(d, { now }));
              setImporting(false);
              setReviewing(false);
              setSaid({ where: "document", text: drafts.length === 1 ? "1 note kept. It is in your lists above." : `${drafts.length} notes kept. They are in your lists above.` });
              refocus("notes-status-document");
            }}
            onCancel={() => {
              setImporting(false);
              setReviewing(false);
              refocus("notes-import");
            }}
          />
        ) : (
          <button id="notes-import" type="button" className={`${secondaryButton} self-start`} onClick={() => setImporting(true)}>
            Add notes from a document
          </button>
        )}
      </section>

      {!reviewing && (
        <button type="button" onClick={onDone} className={`${primaryButton} self-start`}>
          Done
        </button>
      )}
    </section>
  );
}

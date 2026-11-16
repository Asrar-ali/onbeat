"use client";

import { CircleNotch } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { DOCUMENT_ACCEPT, notesFromDocument, type DocumentResult } from "@/lib/profiles/document-client";
import { documentLabel } from "@/lib/profiles/document-notes";
import type { DraftNote } from "@/lib/profiles/notes";
import { fieldLabel, hint, primaryButton, secondaryButton, textArea } from "./ui";

/** A file picker button that looks like every other secondary button. */
export const fileInputClass =
  "min-h-12 max-w-full text-body file:mr-3 file:min-h-12 file:cursor-pointer file:rounded-control file:border-2 file:border-edge-strong file:bg-raised file:px-4 file:text-body file:font-bold file:text-ink disabled:opacity-60 disabled:file:cursor-not-allowed";

interface Props {
  onSave: (drafts: DraftNote[]) => void;
  onCancel: () => void;
  readDocument?: (file: File) => Promise<DocumentResult>;
  /** Told when the review list opens or closes, so the page can hold back its own exits meanwhile. */
  onReviewing?: (reviewing: boolean) => void;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-09-23" as "23 Sep 2026", the same in every browser. */
const dayText = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

export const draftLabel = (d: DraftNote) => (d.name && !d.text.toLowerCase().includes(d.name.toLowerCase()) ? `${d.name}: ${d.text}` : d.text);

const subscribeOnline = (fn: () => void) => {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
};

interface Review {
  drafts: DraftNote[];
  kept: boolean[];
  edited: boolean[];
  truncated: boolean;
  notSuggested: number;
  /** "From your letter, 23 Sep 2026.": the document's own date, never today's. */
  source: string;
}

/**
 * Notes suggested from a document. OnBeat wrote them, so none is kept until the person ticks it
 * (a supporter can read them aloud; the person chooses). Each says where it came from and can be
 * edited first; an edited note stays unticked until the person ticks it.
 */
export function DocumentImport({ onSave, onCancel, onReviewing, readDocument = notesFromDocument }: Props) {
  const id = useId();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [editing, setEditing] = useState<{ index: number; text: string } | null>(null);
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine !== false, () => true);
  // Every control is the person's target size (a supporter may be the one tapping, but not always).
  const { adaptation } = useCapacity();
  const size = { minHeight: adaptation.targetPx, minWidth: adaptation.targetPx };
  // Cancel while reading: a result that comes back later is ignored.
  const run = useRef(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const [focusEdit, setFocusEdit] = useState<{ index: number; n: number } | null>(null);

  const reviewing = review !== null;
  useEffect(() => {
    onReviewing?.(reviewing);
  }, [reviewing, onReviewing]);
  // Focus: the file box when this opens, the review heading when the list appears.
  useEffect(() => {
    if (reviewing) reviewHeading.current?.focus();
    else fileRef.current?.focus();
  }, [reviewing]);
  useEffect(() => {
    if (focusEdit) document.getElementById(`${id}-edit-${focusEdit.index}`)?.focus();
  }, [focusEdit, id]);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    const mine = ++run.current;
    setReading(true);
    setError(null);
    const result = await readDocument(file);
    if (mine !== run.current) return;
    setReading(false);
    if (result.ok) {
      setReview({
        drafts: result.notes,
        kept: result.notes.map(() => false),
        edited: result.notes.map(() => false),
        truncated: result.truncated,
        notSuggested: result.notSuggested ?? 0,
        source: `OnBeat wrote these from ${documentLabel(file.name)}, ${result.documentDate ? dayText(result.documentDate) : "date not found"}.`,
      });
    } else setError(result.message);
  };

  const cancel = () => {
    run.current++;
    setReading(false);
    onCancel();
  };

  if (review) {
    const count = review.kept.filter(Boolean).length;
    const set = (i: number, change: Partial<{ kept: boolean; edited: boolean; draft: DraftNote }>) =>
      setReview({
        ...review,
        kept: review.kept.map((k, j) => (j === i && change.kept !== undefined ? change.kept : k)),
        edited: review.edited.map((e, j) => (j === i && change.edited !== undefined ? change.edited : e)),
        drafts: review.drafts.map((d, j) => (j === i && change.draft ? change.draft : d)),
      });
    const box = Math.max(44, adaptation.targetPx);
    return (
      <div className="flex flex-col gap-3">
        <h3 ref={reviewHeading} tabIndex={-1} className="text-reply font-bold outline-none">
          Check these notes
        </h3>
        <p className="text-body">{review.source} Tick the ones to keep.</p>
        <p className="text-body font-bold">Nothing is kept until you tick it.</p>
        {review.truncated && <p className="text-body">The document was long, so only the first part was used.</p>}
        <ul className="flex flex-col gap-2">
          {review.drafts.map((d, i) => (
            <li key={i} className="flex flex-col gap-2 border-b border-edge py-2">
              {editing?.index === i ? (
                <div className="flex flex-col gap-2">
                  <label htmlFor={`${id}-edit`} className={fieldLabel}>
                    Change this note
                  </label>
                  <textarea id={`${id}-edit`} className={textArea} rows={3} maxLength={500} value={editing.text} autoFocus onChange={(e) => setEditing({ index: i, text: e.target.value })} />
                  <p className={hint}>{500 - editing.text.length} characters left</p>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      className={primaryButton}
                      style={size}
                      disabled={!editing.text.trim()}
                      onClick={() => {
                        set(i, { draft: { ...d, text: editing.text.trim() }, kept: false, edited: true });
                        setEditing(null);
                        setFocusEdit((f) => ({ index: i, n: (f?.n ?? 0) + 1 }));
                      }}
                    >
                      Done changing
                    </button>
                    <button
                      type="button"
                      className={secondaryButton}
                      style={size}
                      onClick={() => {
                        setEditing(null);
                        setFocusEdit((f) => ({ index: i, n: (f?.n ?? 0) + 1 }));
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex items-start gap-3">
                    <input
                      id={`${id}-n${i}`}
                      type="checkbox"
                      checked={review.kept[i]}
                      aria-describedby={review.edited[i] ? `${id}-n${i}-from` : undefined}
                      onChange={(e) => set(i, { kept: e.target.checked })}
                      style={{ width: box, height: box }}
                      className="shrink-0 cursor-pointer accent-ink"
                    />
                    <div className="flex min-w-0 flex-col gap-1">
                      <label htmlFor={`${id}-n${i}`} style={{ minHeight: box }} className="flex cursor-pointer items-center text-body break-words">
                        {draftLabel(d)}
                      </label>
                      {review.edited[i] && (
                        <p id={`${id}-n${i}-from`} className={hint}>
                          You changed this.
                        </p>
                      )}
                    </div>
                  </div>
                  <button id={`${id}-edit-${i}`} type="button" className={`${secondaryButton} self-start`} style={size} aria-label={`Edit: ${draftLabel(d)}`} onClick={() => setEditing({ index: i, text: d.text })}>
                    Edit
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        {review.notSuggested > 0 && (
          <p className="text-body">
            {review.notSuggested === 1 ? "1 more item was not suggested." : `${review.notSuggested} more items were not suggested.`} Medicines and doses are left for you to add.
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button type="button" style={size} disabled={count === 0 || !!editing} onClick={() => onSave(review.drafts.filter((_, i) => review.kept[i]))} className={primaryButton}>
            Keep {count} {count === 1 ? "note" : "notes"}
          </button>
          <button type="button" style={size} onClick={onCancel} className={secondaryButton}>
            Cancel
          </button>
        </div>
        {count === 0 && <p className={hint}>Tick at least one note to keep it.</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-[60ch] text-body">
        To write notes from a document, its text is sent to the AI service OnBeat uses. OnBeat doesn&apos;t keep a copy. Replies only ever send the
        few notes that fit the moment.
      </p>
      {!online && <p className="text-body font-bold">This needs the internet.</p>}
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-file`} className={fieldLabel}>
          Choose a document
        </label>
        <p id={`${id}-types`} className={hint}>
          Text, Word or PDF, up to 4 MB.
        </p>
        <input
          ref={fileRef}
          id={`${id}-file`}
          type="file"
          accept={DOCUMENT_ACCEPT}
          aria-describedby={`${id}-types`}
          disabled={reading || !online}
          onChange={(e) => {
            void choose(e.target.files?.[0]);
            // Clearing lets the same file be chosen again after an error.
            e.target.value = "";
          }}
          className={fileInputClass}
        />
      </div>
      <div role="status" className="flex items-center gap-2 text-body">
        {reading && <CircleNotch aria-hidden="true" size={24} weight="bold" className="shrink-0 motion-safe:animate-spin" />}
        {reading ? "Reading your document…" : error}
      </div>
      <button type="button" onClick={cancel} className={`${secondaryButton} self-start`}>
        Cancel
      </button>
    </div>
  );
}

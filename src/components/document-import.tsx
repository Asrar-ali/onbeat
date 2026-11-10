"use client";

import { useId, useState } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { DOCUMENT_ACCEPT, notesFromDocument, type DocumentResult } from "@/lib/profiles/document-client";
import { documentLabel } from "@/lib/profiles/document-notes";
import type { DraftNote } from "@/lib/profiles/notes";
import { fieldLabel, hint, primaryButton, quietButton, secondaryButton, textArea } from "./ui";

interface Props {
  onSave: (drafts: DraftNote[]) => void;
  onCancel: () => void;
  readDocument?: (file: File) => Promise<DocumentResult>;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-09-23" as "23 Sep 2026", the same in every browser. */
const dayText = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

export const draftLabel = (d: DraftNote) => (d.name && !d.text.toLowerCase().includes(d.name.toLowerCase()) ? `${d.name}: ${d.text}` : d.text);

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
export function DocumentImport({ onSave, onCancel, readDocument = notesFromDocument }: Props) {
  const id = useId();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [editing, setEditing] = useState<{ index: number; text: string } | null>(null);
  // Every control is the person's target size (a supporter may be the one tapping, but not always).
  const { adaptation } = useCapacity();
  const size = { minHeight: adaptation.targetPx, minWidth: adaptation.targetPx };

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setError(null);
    const result = await readDocument(file);
    setReading(false);
    if (result.ok) {
      setReview({
        drafts: result.notes,
        kept: result.notes.map(() => false),
        edited: result.notes.map(() => false),
        truncated: result.truncated,
        notSuggested: result.notSuggested ?? 0,
        source: `From ${documentLabel(file.name)}, ${result.documentDate ? dayText(result.documentDate) : "date not found"}.`,
      });
    } else setError(result.message);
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
    return (
      <div className="flex flex-col gap-3">
        <h3 className="text-reply font-bold">Check these notes</h3>
        <p className="text-body">OnBeat wrote these from your document. Tick the ones to keep.</p>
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
                  <textarea id={`${id}-edit`} className={textArea} rows={2} maxLength={500} value={editing.text} autoFocus onChange={(e) => setEditing({ index: i, text: e.target.value })} />
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      className={primaryButton}
                      style={size}
                      disabled={!editing.text.trim()}
                      onClick={() => {
                        set(i, { draft: { ...d, text: editing.text.trim() }, kept: false, edited: true });
                        setEditing(null);
                      }}
                    >
                      Done changing
                    </button>
                    <button type="button" className={secondaryButton} style={size} onClick={() => setEditing(null)}>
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
                      aria-describedby={`${id}-n${i}-from`}
                      onChange={(e) => set(i, { kept: e.target.checked })}
                      style={{ width: Math.max(24, Math.round(adaptation.targetPx / 2)), height: Math.max(24, Math.round(adaptation.targetPx / 2)) }}
                      className="mt-1 shrink-0 accent-ink"
                    />
                    <div className="flex min-w-0 flex-col gap-1">
                      <label htmlFor={`${id}-n${i}`} style={{ minHeight: Math.max(48, adaptation.targetPx) }} className="flex cursor-pointer items-center text-body break-words">
                        {draftLabel(d)}
                      </label>
                      <p id={`${id}-n${i}-from`} className={hint}>
                        {review.source} {review.edited[i] ? "You changed this." : "OnBeat wrote this."}
                      </p>
                    </div>
                  </div>
                  <button type="button" className={`${quietButton} self-start`} style={size} aria-label={`Edit: ${draftLabel(d)}`} onClick={() => setEditing({ index: i, text: d.text })}>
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
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-[60ch] text-body">
        To write notes from a document, its text is sent to the AI service OnBeat uses. OnBeat doesn&apos;t keep a copy. Replies only ever send the
        few notes that fit the moment.
      </p>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-file`} className={fieldLabel}>
          Choose a document (text, Word or PDF, up to 4 MB)
        </label>
        <input
          id={`${id}-file`}
          type="file"
          accept={DOCUMENT_ACCEPT}
          disabled={reading}
          onChange={(e) => {
            void choose(e.target.files?.[0]);
            // Clearing lets the same file be chosen again after an error.
            e.target.value = "";
          }}
          className="min-h-12 max-w-full text-body file:mr-3 file:min-h-12 file:rounded-control file:border-2 file:border-ink/40 file:bg-surface file:px-4 file:font-bold file:text-ink"
        />
      </div>
      <div role="status" className="text-body">
        {reading ? "Reading your document…" : error}
      </div>
      <button type="button" onClick={onCancel} className={`${secondaryButton} self-start`}>
        Cancel
      </button>
    </div>
  );
}

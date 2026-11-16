"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { FieldProposal, FormField } from "@/harness/tools/document-schemas";
import { fieldLabel, hint, primaryButton, secondaryButton, textField } from "@/components/ui";
import { proposalFor } from "./results";

export interface FieldAnswer {
  fieldId: string;
  label: string;
  /** What the person approved or typed; "" for a field left blank. */
  value: string;
}

interface Props {
  fields: FormField[];
  proposals: FieldProposal[] | undefined;
  /** The text of a note, to show where a suggestion comes from. */
  noteText?: (noteId: string) => string | undefined;
  /** Answers already given, so coming back to a field shows what was said. */
  initial?: FieldAnswer[];
  onDone: (answers: FieldAnswer[]) => void;
  onCancel: () => void;
}

const DATE_HINT = "For example: March 2, 1960";

/**
 * The form, one field at a time. A suggestion from the notes is shown with the note it came from and
 * waits for its own tap; a field no note answers is a question for the person. Nothing is filled in
 * until the person says yes to that field.
 */
export function FieldReview({ fields, proposals, noteText, initial, onDone, onCancel }: Props) {
  const [at, setAt] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>(() => Object.fromEntries((initial ?? []).map((a) => [a.fieldId, a.value])));
  const field = fields[at];
  const proposal = proposalFor(field, proposals);

  const answer = (value: string) => {
    const next = { ...answers, [field.id]: value };
    setAnswers(next);
    if (at + 1 < fields.length) setAt(at + 1);
    else onDone(fields.map((f) => ({ fieldId: f.id, label: f.label, value: next[f.id] ?? "" })));
  };

  return (
    <FieldCard
      key={field.id}
      field={field}
      proposal={proposal}
      note={proposal.source === "ask" ? undefined : noteText?.(proposal.source)}
      given={answers[field.id]}
      position={at + 1}
      total={fields.length}
      onUse={answer}
      onBlank={() => answer("")}
      onBack={at > 0 ? () => setAt(at - 1) : onCancel}
      backLabel="Back"
    />
  );
}

interface CardProps {
  field: FormField;
  proposal: FieldProposal;
  note?: string;
  /** What the person already answered for this field; "" for a field left blank. */
  given?: string;
  position: number;
  total: number;
  onUse: (value: string) => void;
  onBlank: () => void;
  onBack: () => void;
  backLabel: string;
}

function FieldCard({ field, proposal, note, given, position, total, onUse, onBlank, onBack, backLabel }: CardProps) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const suggested = proposal.source !== "ask" && proposal.value !== "";
  // Coming back to a field that has an answer shows that answer, ready to keep or change.
  const answered = given !== undefined && given !== "";
  const [editing, setEditing] = useState(answered);
  const [draft, setDraft] = useState(answered ? given : suggested ? proposal.value : "");
  const asking = !suggested || editing;
  const options = field.kind === "check" ? ["Yes", "No"] : field.kind === "choice" ? (field.options ?? []) : null;
  const prompt = suggested ? "Your answer" : (proposal.question ?? "Your answer");

  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <section aria-labelledby={`${id}-h`} className="flex flex-col gap-4">
      <p className={hint} role="status">
        Question {position} of {total}
      </p>
      <h2 id={`${id}-h`} ref={heading} tabIndex={-1} className="text-reply font-bold outline-none">
        {field.label}
      </h2>

      {suggested && !editing && (
        <div className="flex flex-col gap-2">
          <p className={fieldLabel}>Your note says</p>
          <p className="rounded-control border-2 border-edge bg-raised px-4 py-3 text-reply font-semibold">{proposal.value}</p>
          {note && <p className={hint}>From your note: &ldquo;{note.length > 70 ? `${note.slice(0, 67).trimEnd()}...` : note}&rdquo;</p>}
        </div>
      )}

      {asking && (
        <div className="flex flex-col gap-2">
          {options ? (
            <fieldset className="flex flex-col gap-1">
              <legend className={fieldLabel}>{prompt}</legend>
              {options.map((o) => (
                <label key={o} className="flex min-h-12 cursor-pointer items-center gap-3 py-1 text-body">
                  <input type="radio" name={`${id}-choice`} value={o} checked={draft === o} onChange={() => setDraft(o)} className="size-6 shrink-0 accent-ink" />
                  {o}
                </label>
              ))}
            </fieldset>
          ) : (
            <div className="flex flex-col gap-1">
              <label htmlFor={`${id}-answer`} className={fieldLabel}>
                {prompt}
              </label>
              <input id={`${id}-answer`} type="text" autoComplete="off" value={draft} onChange={(e) => setDraft(e.target.value)} className={textField} />
              {field.kind === "date" && <p className={hint}>{DATE_HINT}</p>}
            </div>
          )}
          {!suggested && <p className="text-body">Nothing in your notes answers this, so it is your call.</p>}
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        {suggested && !editing ? (
          <>
            <button type="button" onClick={() => onUse(proposal.value)} className={primaryButton}>
              Use this answer
            </button>
            <button type="button" onClick={() => setEditing(true)} className={secondaryButton}>
              Change it
            </button>
          </>
        ) : (
          <>
            <button type="button" disabled={!draft.trim()} aria-describedby={!draft.trim() ? `${id}-why` : undefined} onClick={() => onUse(draft.trim())} className={primaryButton}>
              Use my answer
            </button>
            {!draft.trim() && (
              <p id={`${id}-why`} className="basis-full text-body">
                Type an answer or leave it blank.
              </p>
            )}
          </>
        )}
        <button type="button" onClick={onBlank} className={secondaryButton}>
          Leave blank
        </button>
        <button type="button" onClick={onBack} className={secondaryButton}>
          {backLabel}
        </button>
      </div>
    </section>
  );
}

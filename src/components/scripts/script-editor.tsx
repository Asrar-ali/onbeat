"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useScanRegion } from "@/harness/input/selectable";
import { deleteScript, listScripts, moveStep, saveScript, SCRIPT_LIMITS, type Script } from "@/harness/scripts/store";
import type { KeyValue } from "@/lib/profiles/kv";
import { fieldLabel, hint, primaryButton, screenCard, secondaryButton, textArea, textField } from "../ui";

interface Props {
  profileId: string;
  /** Where scripts are kept. The profile database when left out. */
  kv?: KeyValue;
  /** Opens a script in the runner. */
  onRun: (script: Script) => void;
  onClose: () => void;
  announce: (text: string) => void;
}

interface Row {
  key: string;
  text: string;
}

interface Draft {
  id?: string;
  title: string;
  rows: Row[];
  pack?: string;
}

const newRow = (text = ""): Row => ({ key: crypto.randomUUID(), text });
const MISSING = "Give your script a title and at least one step.";

/**
 * Where scripts are written on a good day: a list to run, edit or delete, and a form with a title and
 * steps that can be moved up and down. Nothing here needs a network.
 */
export function ScriptEditor({ profileId, kv, onRun, onClose, announce }: Props) {
  const region = useScanRegion<HTMLDivElement>("cards");
  const [scripts, setScripts] = useState<Script[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();

  /** Bumped after a change, so the list is read from the device again. */
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);

  useEffect(() => {
    let current = true;
    listScripts(profileId, kv)
      .then((list) => current && setScripts(list))
      .catch(() => {
        if (!current) return;
        setScripts([]);
        setError("Couldn't read your scripts.");
      });
    return () => {
      current = false;
    };
  }, [profileId, kv, version]);

  // Focus goes to the heading when the form opens and when the list comes back.
  const editing = draft !== null;
  useEffect(() => {
    headingRef.current?.focus();
  }, [editing]);

  const edit = (s?: Script) => {
    setError(null);
    setConfirmId(null);
    setDraft(s ? { id: s.id, title: s.title, rows: s.steps.map((t) => newRow(t)), pack: s.pack } : { title: "", rows: [newRow()] });
  };

  const update = (change: (d: Draft) => Draft) => setDraft((d) => (d ? change(d) : d));

  const save = async () => {
    if (!draft) return;
    const steps = draft.rows.map((r) => r.text.trim()).filter(Boolean);
    if (!draft.title.trim() || steps.length === 0) {
      setError(MISSING);
      return;
    }
    try {
      await saveScript(profileId, { id: draft.id, title: draft.title, steps, ...(draft.pack ? { pack: draft.pack } : {}) }, kv);
    } catch (err) {
      setError(err instanceof Error && /too many/i.test(err.message) ? err.message : "Couldn't save the script. Check the title and steps.");
      return;
    }
    setError(null);
    setDraft(null);
    announce("Script saved");
    reload();
  };

  const remove = async (s: Script) => {
    try {
      await deleteScript(profileId, s.id, kv);
    } catch {
      setError("Couldn't delete the script.");
      return;
    }
    setConfirmId(null);
    announce("Script deleted");
    reload();
  };

  if (draft) {
    return (
      <div ref={region} className={`${screenCard} flex flex-col gap-5`}>
        <h2 ref={headingRef} tabIndex={-1} className="text-reply font-bold">
          {draft.id ? "Edit script" : "New script"}
        </h2>
        <p className={hint}>Write what you want to say, one step at a time. On a hard day you can say each step with one tap.</p>
        <div className="flex flex-col gap-2">
          <label htmlFor={titleId} className={fieldLabel}>
            Title
          </label>
          <input id={titleId} className={textField} value={draft.title} maxLength={SCRIPT_LIMITS.title} onChange={(e) => update((d) => ({ ...d, title: e.target.value }))} />
        </div>
        <ol className="flex flex-col gap-4">
          {draft.rows.map((row, i) => (
            <li key={row.key} className="flex flex-col gap-2">
              <label htmlFor={`${titleId}-${row.key}`} className={fieldLabel}>{`Step ${i + 1}`}</label>
              <textarea
                id={`${titleId}-${row.key}`}
                className={textArea}
                rows={2}
                value={row.text}
                maxLength={SCRIPT_LIMITS.step}
                onChange={(e) => update((d) => ({ ...d, rows: d.rows.map((r) => (r.key === row.key ? { ...r, text: e.target.value } : r)) }))}
              />
              <div className="flex flex-wrap gap-2">
                <button type="button" className={secondaryButton} disabled={i === 0} aria-label={`Move step ${i + 1} up`} onClick={() => update((d) => ({ ...d, rows: moveStep(d.rows, i, -1) }))}>
                  Up
                </button>
                <button
                  type="button"
                  className={secondaryButton}
                  disabled={i === draft.rows.length - 1}
                  aria-label={`Move step ${i + 1} down`}
                  onClick={() => update((d) => ({ ...d, rows: moveStep(d.rows, i, 1) }))}
                >
                  Down
                </button>
                <button
                  type="button"
                  className={secondaryButton}
                  aria-label={`Remove step ${i + 1}`}
                  onClick={() => update((d) => ({ ...d, rows: d.rows.length > 1 ? d.rows.filter((r) => r.key !== row.key) : [newRow()] }))}
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ol>
        <button type="button" className={`${secondaryButton} self-start`} disabled={draft.rows.length >= SCRIPT_LIMITS.steps} onClick={() => update((d) => ({ ...d, rows: [...d.rows, newRow()] }))}>
          Add step
        </button>
        {error && (
          <p role="alert" className="text-body font-bold">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button type="button" className={primaryButton} onClick={() => void save()}>
            Save script
          </button>
          <button
            type="button"
            className={secondaryButton}
            onClick={() => {
              setError(null);
              setDraft(null);
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={region} className={`${screenCard} flex flex-col gap-5`}>
      <h2 ref={headingRef} tabIndex={-1} className="text-reply font-bold">
        Scripts
      </h2>
      <p className={hint}>Things you want to say, ready on a good day and said one step at a time on a hard one. They stay on this device.</p>
      {error && (
        <p role="alert" className="text-body font-bold">
          {error}
        </p>
      )}
      {scripts !== null && scripts.length === 0 && <p className="text-body">You have no scripts yet.</p>}
      <ul className="flex flex-col gap-4">
        {(scripts ?? []).map((s) => (
          <li key={s.id} className="flex flex-col gap-3 rounded-control border-2 border-edge bg-raised p-4">
            <div className="flex flex-col gap-1">
              <p className="text-reply font-bold">{s.title}</p>
              <p className={hint}>{s.steps.length === 1 ? "1 step" : `${s.steps.length} steps`}</p>
            </div>
            {confirmId === s.id ? (
              <div className="flex flex-col gap-3">
                <p className="text-body font-bold">{`Delete "${s.title}"? This can't be undone.`}</p>
                <div className="flex flex-wrap gap-3">
                  <button type="button" className={primaryButton} onClick={() => void remove(s)}>
                    Delete
                  </button>
                  <button type="button" className={secondaryButton} onClick={() => setConfirmId(null)}>
                    Keep it
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-3">
                <button type="button" className={primaryButton} aria-label={`Run ${s.title}`} onClick={() => onRun(s)}>
                  Run
                </button>
                <button type="button" className={secondaryButton} aria-label={`Edit ${s.title}`} onClick={() => edit(s)}>
                  Edit
                </button>
                <button type="button" className={secondaryButton} aria-label={`Delete ${s.title}`} onClick={() => setConfirmId(s.id)}>
                  Delete
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-3">
        <button type="button" className={primaryButton} onClick={() => edit()}>
          New script
        </button>
        <button type="button" className={secondaryButton} onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}

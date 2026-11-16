"use client";

import { useEffect, useId, useRef, useState, type ComponentProps } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { Selectable, useScanRegion } from "@/harness/input/selectable";
import { deleteScript, listScripts, moveStep, saveScript, SCRIPT_LIMITS, type Script } from "@/harness/scripts/store";
import type { KeyValue } from "@/lib/profiles/kv";
import { ScreenHeader } from "../screen-header";
import { dangerButton, fieldLabel, hint, primaryButton, screenCard, secondaryButton, textArea, textField } from "../ui";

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
  /** The words as they were when the form opened, to tell whether anything was changed. */
  opened: string;
}

const newRow = (text = ""): Row => ({ key: crypto.randomUUID(), text });
const wordsOf = (d: Pick<Draft, "title" | "rows">) => JSON.stringify([d.title, d.rows.map((r) => r.text)]);
const MISSING = "Give your script a title and at least one step.";

type ActionProps = Omit<ComponentProps<typeof Selectable>, "group" | "order" | "style"> & { variant?: "primary" | "secondary" | "danger" };

/** A button every way of choosing works on, at the size the person's hands need. */
function Action({ variant = "secondary", className = "", ...rest }: ActionProps) {
  const { adaptation } = useCapacity();
  return <Selectable {...rest} group="cards" order={1} style={{ minHeight: Math.max(48, adaptation.targetPx) }} className={`${variant === "primary" ? primaryButton : variant === "danger" ? dangerButton : secondaryButton} ${className}`} />;
}

/**
 * Where scripts are written on a good day: a list to run, edit or delete, and a form with a title and
 * steps that can be moved up and down. Nothing here needs a network.
 */
export function ScriptEditor({ profileId, kv, onRun, onClose, announce }: Props) {
  // The text boxes are reached by a switch through the region; the buttons register themselves.
  const region = useScanRegion<HTMLDivElement>("cards");
  const [scripts, setScripts] = useState<Script[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "Script saved." on the list, and a removed step that can be put back.
  const [savedNote, setSavedNote] = useState("");
  const [removed, setRemoved] = useState<{ row: Row; index: number } | null>(null);
  const [focusId, setFocusId] = useState<{ id: string; n: number } | null>(null);
  const refocus = (id: string) => setFocusId((f) => ({ id, n: (f?.n ?? 0) + 1 }));
  useEffect(() => {
    if (focusId) document.getElementById(focusId.id)?.focus();
  }, [focusId]);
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
    setSavedNote("");
    setRemoved(null);
    setConfirmId(null);
    setDiscarding(false);
    const base = s ? { id: s.id, title: s.title, rows: s.steps.map((t) => newRow(t)), pack: s.pack } : { title: "", rows: [newRow()] };
    setDraft({ ...base, opened: wordsOf(base) });
  };

  const update = (change: (d: Draft) => Draft) => {
    setDiscarding(false);
    // The problem was about what was missing; once the person types, it no longer applies.
    setError(null);
    setDraft((d) => (d ? change(d) : d));
  };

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
    setSavedNote("Script saved.");
    setRemoved(null);
    reload();
  };

  const leaveForm = () => {
    setError(null);
    setDiscarding(false);
    setRemoved(null);
    setDraft(null);
  };

  const remove = async (s: Script) => {
    try {
      await deleteScript(profileId, s.id, kv);
    } catch {
      setError("Couldn't delete the script.");
      return;
    }
    setConfirmId(null);
    setSavedNote("Script deleted.");
    announce("Script deleted");
    reload();
  };

  if (draft) {
    const dirty = wordsOf(draft) !== draft.opened;
    return (
      <div ref={region} className={`${screenCard} flex flex-col gap-5`}>
        <ScreenHeader id={`${titleId}-h`} title={draft.id ? "Edit script" : "New script"} headingRef={headingRef}>
          <Action onSelect={() => (dirty ? setDiscarding(true) : leaveForm())}>Back</Action>
        </ScreenHeader>
        <p className={hint}>Write what you want to say, one step at a time. On a hard day you can say each step with one tap.</p>
        <div className="flex flex-col gap-2">
          <label htmlFor={titleId} className={fieldLabel}>
            Title
          </label>
          <input id={titleId} className={textField} value={draft.title} maxLength={SCRIPT_LIMITS.title} aria-describedby={`${titleId}-count`} onChange={(e) => update((d) => ({ ...d, title: e.target.value }))} />
          <p id={`${titleId}-count`} className={SCRIPT_LIMITS.title - draft.title.length <= 15 ? "text-note font-bold" : "sr-only"}>
            {SCRIPT_LIMITS.title - draft.title.length} characters left
          </p>
        </div>
        <ol className="flex flex-col gap-4">
          {draft.rows.map((row, i) => (
            <li key={row.key} className="flex flex-col gap-2">
              <label htmlFor={`${titleId}-${row.key}`} className={fieldLabel}>{`Step ${i + 1}`}</label>
              <textarea
                id={`${titleId}-${row.key}`}
                className={textArea}
                rows={3}
                value={row.text}
                maxLength={SCRIPT_LIMITS.step}
                onChange={(e) => update((d) => ({ ...d, rows: d.rows.map((r) => (r.key === row.key ? { ...r, text: e.target.value } : r)) }))}
              />
              <div className="flex flex-wrap gap-2">
                <Action disabled={i === 0} aria-label={`Move step ${i + 1} up`} onSelect={() => update((d) => ({ ...d, rows: moveStep(d.rows, i, -1) }))}>
                  Up
                </Action>
                <Action disabled={i === draft.rows.length - 1} aria-label={`Move step ${i + 1} down`} onSelect={() => update((d) => ({ ...d, rows: moveStep(d.rows, i, 1) }))}>
                  Down
                </Action>
                <Action
                  aria-label={`Remove step ${i + 1}`}
                  onSelect={() => {
                    // The step can be put back; focus goes to the step that takes its place.
                    const next = draft.rows[i + 1] ?? draft.rows[i - 1];
                    if (draft.rows.length > 1) setRemoved({ row, index: i });
                    update((d) => ({ ...d, rows: d.rows.length > 1 ? d.rows.filter((r) => r.key !== row.key) : [newRow()] }));
                    refocus(draft.rows.length > 1 && next ? `${titleId}-${next.key}` : "script-undo");
                    announce(`Step ${i + 1} removed.`);
                  }}
                >
                  Remove
                </Action>
              </div>
            </li>
          ))}
        </ol>
        {removed && (
          <p className="flex flex-wrap items-center gap-3 text-body font-bold">
            <span>{`Step ${removed.index + 1} removed.`}</span>
            <Action
              id="script-undo"
              aria-label={`Put back step ${removed.index + 1}`}
              onSelect={() => {
                const back = removed;
                setRemoved(null);
                update((d) => ({ ...d, rows: [...d.rows.slice(0, back.index), back.row, ...d.rows.slice(back.index)] }));
                refocus(`${titleId}-${back.row.key}`);
              }}
            >
              Undo
            </Action>
          </p>
        )}
        <Action className="self-start" disabled={draft.rows.length >= SCRIPT_LIMITS.steps} onSelect={() => update((d) => ({ ...d, rows: [...d.rows, newRow()] }))}>
          Add step
        </Action>
        {error && (
          <p role="alert" className="text-body font-bold">
            {error}
          </p>
        )}
        {discarding ? (
          <div className="flex flex-col gap-3">
            <p className="text-body font-bold">Discard your changes?</p>
            <div className="flex flex-wrap gap-3">
              <Action variant="primary" onSelect={leaveForm}>
                Discard
              </Action>
              <Action onSelect={() => setDiscarding(false)}>Keep editing</Action>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-3">
            <Action variant="primary" onSelect={() => void save()}>
              Save script
            </Action>
            <Action onSelect={() => (dirty ? setDiscarding(true) : leaveForm())}>Cancel</Action>
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={region} className={`${screenCard} flex flex-col gap-5`}>
      <ScreenHeader id={`${titleId}-h`} title="Scripts" headingRef={headingRef}>
        <Action onSelect={onClose}>Back</Action>
      </ScreenHeader>
      {savedNote && (
        <p role="status" className="text-body font-bold">
          {savedNote}
        </p>
      )}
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
                <p className="text-body font-bold break-words">{`Delete "${s.title.length > 40 ? `${s.title.slice(0, 37).trimEnd()}...` : s.title}"? This can't be undone.`}</p>
                <div className="grid grid-cols-2 gap-3">
                  <Action onSelect={() => setConfirmId(null)}>Keep</Action>
                  <Action variant="danger" onSelect={() => void remove(s)}>
                    Delete
                  </Action>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-3">
                <Action variant="primary" aria-label={`Run ${s.title}`} onSelect={() => onRun(s)}>
                  Run
                </Action>
                <Action aria-label={`Edit ${s.title}`} onSelect={() => edit(s)}>
                  Edit
                </Action>
                <Action aria-label={`Delete ${s.title}`} onSelect={() => setConfirmId(s.id)}>
                  Delete
                </Action>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-3">
        <Action variant="primary" onSelect={() => edit()}>
          New script
        </Action>
        <Action onSelect={onClose}>Done</Action>
      </div>
    </div>
  );
}

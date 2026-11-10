"use client";

import { useId, useState } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { Selectable, useSelectable } from "@/harness/input/selectable";
import { addedReason, SOURCE_LABEL, tickedByDefault, UNTRUSTED_WARNING, type ReviewLine } from "@/harness/policy/lines";
import type { ProposedAction } from "@/harness/agent/types";
import type { KeptLine } from "@/harness/policy/types";
import { fieldLabel, primaryButton, quietButton, secondaryButton, textArea } from "../ui";

const WHAT_HAPPENS: Record<ProposedAction["tier"], string> = {
  read: "This only looks. Nothing changes.",
  draft: "This only writes words for you to read.",
  local: "This saves on this phone only.",
  external: "OnBeat sends nothing. Your own app opens, and you press send.",
};

interface Props {
  action: ProposedAction;
  token: string;
  /** Which card this is when several wait, so a switch goes through them in order. */
  position?: number;
  /** `kept`: for a card with lines, the lines the person kept, in order, with their new words if changed. */
  onApprove: (a: ProposedAction, token: string, kept?: KeptLine[]) => void;
  onDeny: (id: string) => void;
}

/**
 * A question the person answers before anything happens. It shows everything that would go out
 * (the whole preview, not only the short summary), and "Do it" or "Don't". Lines to save or say are
 * a checklist instead: one line per row, tagged with where it came from, only the person's own ticked.
 */
export function ApprovalCard(props: Props) {
  const id = useId();
  const { action } = props;
  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-3 rounded-control border-2 border-ink bg-surface px-4 py-4 shadow-lift">
      <h3 id={`${id}-title`} className="text-body font-bold">
        Needs your OK
      </h3>
      {action.items?.length ? <LinesCard {...props} items={action.items} id={id} /> : <PreviewCard {...props} id={id} />}
    </section>
  );
}

function PreviewCard({ action, token, position = 0, onApprove, onDeny, id }: Props & { id: string }) {
  const { adaptation } = useCapacity();
  const size = { minHeight: adaptation.targetPx };
  return (
    <>
      <p id={`${id}-summary`} className="text-body break-words">
        {action.summary}
      </p>
      <div role="group" aria-labelledby={`${id}-preview-label`} className="flex flex-col gap-1">
        <p id={`${id}-preview-label`} className="text-label font-bold">
          Exactly what will go out
        </p>
        <pre tabIndex={0} className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-control border-2 border-edge bg-raised px-4 py-3 text-body font-sans">
          {action.preview}
        </pre>
      </div>
      <p className="text-label text-muted">{WHAT_HAPPENS[action.tier]}</p>
      <div className="flex flex-wrap gap-3">
        <Selectable group="cards" order={position * 1000} data-scan-group="cards" aria-describedby={`${id}-summary`} style={size} className={primaryButton} onSelect={() => onApprove(action, token)}>
          Do it
        </Selectable>
        <Selectable group="cards" order={position * 1000 + 1} data-scan-group="cards" aria-describedby={`${id}-summary`} style={size} className={secondaryButton} onSelect={() => onDeny(action.id)}>
          Don&apos;t
        </Selectable>
      </div>
    </>
  );
}

interface Row extends ReviewLine {
  key: number;
  ticked: boolean;
  edited: boolean;
}

/** What the lines are for, in a few words: a script's title, "A note", or where a message goes. */
function heading(action: ProposedAction): string {
  const title = (action.args as { title?: unknown } | null)?.title;
  if (action.tool === "script.prepare" && typeof title === "string") return `Script: ${title}`;
  if (action.tool === "notes.propose") return "A note to keep";
  if (action.tool === "phrase.save") return "A phrase to keep";
  if (action.tool === "message.draft") return "A message for you to check";
  // A handoff: the preview's first lines say who it goes to and its title, never the words themselves.
  const head = action.preview.split("\n").filter((l) => /^(?:Text message to|Email to|Call|Title:) /.test(l));
  return head.length ? head.join(". ") : "Words to hand over";
}

function LinesCard({ action, token, position = 0, onApprove, onDeny, id, items }: Props & { id: string; items: ReviewLine[] }) {
  const { adaptation } = useCapacity();
  const size = { minHeight: Math.max(48, adaptation.targetPx) };
  const [rows, setRows] = useState<Row[]>(() => items.map((l, key) => ({ ...l, key, ticked: tickedByDefault(l), edited: false })));
  const [editing, setEditing] = useState<{ key: number; text: string } | null>(null);
  const ticked = rows.filter((r) => r.ticked);
  const local = action.tier === "local";
  const update = (key: number, change: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));
  // A switch reaches each row's controls in reading order, then Save and Don't save.
  const order = (row: number, control: number) => position * 1000 + row * 3 + control;

  const warned = action.warned || action.summary.startsWith(UNTRUSTED_WARNING);
  return (
    <>
      {warned && (
        <p role="alert" className="rounded-control border-2 border-ink bg-raised px-4 py-3 text-body font-bold">
          {UNTRUSTED_WARNING}
        </p>
      )}
      <p className="text-body font-bold break-words">{heading(action)}</p>
      {action.note && <p className="text-body">{action.note}</p>}
      <p id={`${id}-how`} className="text-body">
        Tick the lines to keep. {local ? "Nothing is saved until you tick it." : "Nothing goes out until you tick it."}
      </p>
      <ul aria-label="Lines" className="flex flex-col gap-3">
        {rows.map((r, i) => (
          <li key={r.key} className="flex flex-col gap-2 rounded-control border-2 border-edge bg-raised px-4 py-3">
            {editing?.key === r.key ? (
              <div className="flex flex-col gap-2">
                <label htmlFor={`${id}-edit-${r.key}`} className={fieldLabel}>
                  Change this line
                </label>
                <textarea id={`${id}-edit-${r.key}`} className={textArea} rows={2} maxLength={300} value={editing.text} autoFocus onChange={(e) => setEditing({ key: r.key, text: e.target.value })} />
                <div className="flex flex-wrap gap-3">
                  <Selectable
                    group="cards"
                    order={order(i, 0)}
                    style={size}
                    className={primaryButton}
                    disabled={!editing.text.trim()}
                    onSelect={() => {
                      // Words the person wrote themselves are theirs, so the line is ticked.
                      update(r.key, { text: editing.text.trim(), source: "you", detail: undefined, ticked: true, edited: true });
                      setEditing(null);
                    }}
                  >
                    Done changing
                  </Selectable>
                  <Selectable group="cards" order={order(i, 1)} style={size} className={secondaryButton} onSelect={() => setEditing(null)}>
                    Cancel
                  </Selectable>
                </div>
              </div>
            ) : (
              <>
                <LineBox id={`${id}-line-${r.key}`} row={r} order={order(i, 0)} size={size} onToggle={(on) => update(r.key, { ticked: on })} />
                <div className="flex flex-wrap gap-3 pl-11">
                  <Selectable group="cards" order={order(i, 1)} style={size} className={quietButton} aria-label={`Edit: ${r.text}`} onSelect={() => setEditing({ key: r.key, text: r.text })}>
                    Edit
                  </Selectable>
                  <Selectable group="cards" order={order(i, 2)} style={size} className={quietButton} aria-label={`Remove: ${r.text}`} onSelect={() => setRows((all) => all.filter((x) => x.key !== r.key))}>
                    Remove
                  </Selectable>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
      <p aria-live="polite" className="text-label text-muted">
        {ticked.length === 1 ? "1 line ticked." : `${ticked.length} lines ticked.`} {WHAT_HAPPENS[action.tier]}
      </p>
      <div className="flex flex-wrap gap-3">
        <Selectable
          group="cards"
          order={position * 1000 + 900}
          data-scan-group="cards"
          aria-describedby={`${id}-how`}
          style={size}
          className={primaryButton}
          disabled={!ticked.length || !!editing}
          onSelect={() => onApprove(action, token, ticked.map((r) => (r.edited ? { i: r.key, text: r.text } : { i: r.key })))}
        >
          {local ? "Save on this phone" : "Do it"}
        </Selectable>
        <Selectable group="cards" order={position * 1000 + 901} data-scan-group="cards" style={size} className={secondaryButton} onSelect={() => onDeny(action.id)}>
          {local ? "Don't save" : "Don't"}
        </Selectable>
      </div>
    </>
  );
}

function LineBox({ id, row, order, size, onToggle }: { id: string; row: Row; order: number; size: { minHeight: number }; onToggle: (on: boolean) => void }) {
  const { register } = useSelectable<HTMLInputElement>({ group: "cards", order, label: row.text });
  const tag = row.edited ? "You changed this" : SOURCE_LABEL[row.source];
  const why = addedReason(row);
  return (
    <div className="flex items-start gap-3">
      <input
        ref={register}
        id={id}
        type="checkbox"
        checked={row.ticked}
        onChange={(e) => onToggle(e.target.checked)}
        aria-describedby={`${id}-tag`}
        className="mt-1 size-8 shrink-0 accent-ink"
      />
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={id} style={size} className="flex cursor-pointer items-center text-reply font-semibold break-words">
          {row.text}
        </label>
        <p id={`${id}-tag`} className={`text-label ${row.source === "added" && !row.edited ? "font-bold" : "text-muted"}`}>
          {tag}
          {why && !row.edited ? `. ${why}` : "."}
        </p>
      </div>
    </div>
  );
}

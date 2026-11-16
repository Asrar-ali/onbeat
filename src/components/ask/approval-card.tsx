"use client";

import { Check, DotsThree, Notepad, Sparkle } from "@phosphor-icons/react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { useMedia } from "@/lib/use-media";
import { useCapacity } from "@/harness/ability/capacity-context";
import { Selectable, useSelectable } from "@/harness/input/selectable";
import { addedReason, SOURCE_LABEL, tickedByDefault, UNTRUSTED_WARNING, type ReviewLine } from "@/harness/policy/lines";
import type { ProposedAction } from "@/harness/agent/types";
import type { KeptLine } from "@/harness/policy/types";
import { dangerQuietButton, fieldLabel, hint, primaryButton, quietButton, secondaryButton, textArea } from "../ui";

/** A phone-sized screen says "phone"; a wider one says "computer". `serverValue` true: the card only shows after the page is live. */
const PHONE = "(max-width: 47.99rem)";
export const deviceNoun = (phone: boolean) => (phone ? "this phone" : "this computer");

const whatHappens = (tier: ProposedAction["tier"], device: string): string =>
  ({
    read: "This only looks. Nothing changes.",
    draft: "This only writes words for you to read.",
    local: `This saves on ${device} only.`,
    external: "OnBeat sends nothing. Your own app opens, and you press send.",
  })[tier];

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
  const device = deviceNoun(useMedia(PHONE));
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
      <p className="text-label text-muted">{whatHappens(action.tier, device)}</p>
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
  /** Taken off the card by the person: shown struck through with "Put back", and never saved. */
  removed: boolean;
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
  return head.length ? head.join(". ") : action.tier === "local" ? "Lines to save" : "Lines to use";
}

const EDIT_MAX = 300;

function LinesCard({ action, token, position = 0, onApprove, onDeny, id, items }: Props & { id: string; items: ReviewLine[] }) {
  const { adaptation } = useCapacity();
  const device = deviceNoun(useMedia(PHONE));
  const size = { minHeight: Math.max(48, adaptation.targetPx) };
  const [rows, setRows] = useState<Row[]>(() => items.map((l, key) => ({ ...l, key, ticked: tickedByDefault(l), edited: false, removed: false })));
  const [editing, setEditing] = useState<{ key: number; text: string } | null>(null);
  // Which line has its Change / Remove buttons showing; they stay out of the way until asked for.
  const [more, setMore] = useState<number | null>(null);
  // Where focus goes after the card changes under the person's hands (an id; `n` makes a repeat count).
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    if (focus) document.getElementById(focus.id)?.focus();
  }, [focus]);
  const refocus = (to: string) => setFocus((f) => ({ id: to, n: (f?.n ?? 0) + 1 }));
  const moreId = (key: number) => `${id}-more-${key}`;
  const live = rows.filter((r) => !r.removed);
  const ticked = live.filter((r) => r.ticked);
  const local = action.tier === "local";
  const update = (key: number, change: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));
  // A switch reaches each row's controls in reading order, then Save and Don't save.
  const order = (row: number, control: number) => position * 1000 + row * 5 + control;

  const warned = action.warned || action.summary.startsWith(UNTRUSTED_WARNING);
  // The model's own note may already say to tick the lines: say it once.
  const noteTells = !!action.note && /\btick\b/i.test(action.note);
  const count = ticked.length;
  const noun = count === 1 ? "line" : "lines";
  const saveLabel = local ? (count ? `Save ${count} ${noun}` : "Save lines") : "Do it";
  const empty = live.length === 0;
  // Why Save is off, said next to it.
  const whyOff = editing ? "Finish changing this line first." : count === 0 && !empty ? "Tick at least one line to save it." : "";
  return (
    <>
      {warned && (
        <p role="alert" className="rounded-control border-2 border-ink bg-raised px-4 py-3 text-body font-bold">
          {UNTRUSTED_WARNING}
        </p>
      )}
      <p className="text-body font-bold break-words">{heading(action)}</p>
      {action.note && <p className="text-body">{action.note}</p>}
      {empty ? (
        <p id={`${id}-how`} role="status" className="text-body font-bold">
          No lines left. Nothing will be saved.
        </p>
      ) : (
        <p id={`${id}-how`} className="text-body">
          {noteTells ? "" : "Tick the lines to keep. "}
          {local ? "Nothing is saved until you tick it." : "Nothing goes out until you tick it."}
        </p>
      )}
      <ul aria-label="Lines" className="flex flex-col gap-3">
        {rows.map((r, i) => (
          <li key={r.key} className="flex flex-col gap-2 rounded-control border-2 border-edge bg-raised px-3 py-3 max-sm:rounded-none max-sm:border-x-0 max-sm:px-0">
            {r.removed ? (
              <div className="flex flex-col gap-2">
                <p className="text-body break-words">
                  <span className="font-bold">Removed: </span>
                  <s>{r.text}</s>
                </p>
                <div>
                  <Selectable
                    group="cards"
                    order={order(i, 0)}
                    id={`${id}-back-${r.key}`}
                    style={size}
                    className={secondaryButton}
                    aria-label={`Put back: ${r.text}`}
                    onSelect={() => {
                      update(r.key, { removed: false });
                      refocus(moreId(r.key));
                    }}
                  >
                    Put back
                  </Selectable>
                </div>
              </div>
            ) : editing?.key === r.key ? (
              <div className="flex flex-col gap-2">
                <label htmlFor={`${id}-edit-${r.key}`} className={fieldLabel}>
                  Change this line
                </label>
                <textarea
                  id={`${id}-edit-${r.key}`}
                  className={textArea}
                  rows={3}
                  maxLength={EDIT_MAX}
                  value={editing.text}
                  autoFocus
                  aria-describedby={`${id}-edit-count-${r.key}`}
                  onChange={(e) => setEditing({ key: r.key, text: e.target.value })}
                />
                <p id={`${id}-edit-count-${r.key}`} className={hint}>
                  {EDIT_MAX - editing.text.length} characters left
                </p>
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
                      setMore(null);
                      refocus(moreId(r.key));
                    }}
                  >
                    Done changing
                  </Selectable>
                  <Selectable
                    group="cards"
                    order={order(i, 1)}
                    style={size}
                    className={secondaryButton}
                    onSelect={() => {
                      setEditing(null);
                      refocus(moreId(r.key));
                    }}
                  >
                    Cancel
                  </Selectable>
                </div>
              </div>
            ) : (
              <>
                <LineBox id={`${id}-line-${r.key}`} row={r} order={order(i, 0)} size={size} onToggle={(on) => update(r.key, { ticked: on })}>
                  <Selectable
                    group="cards"
                    order={order(i, 1)}
                    id={moreId(r.key)}
                    aria-expanded={more === r.key}
                    aria-label={`More for: ${r.text}`}
                    style={size}
                    className={`${quietButton} self-start`}
                    onSelect={() => setMore(more === r.key ? null : r.key)}
                  >
                    <DotsThree aria-hidden="true" size={24} weight="bold" className="mr-1 inline" />
                    More
                  </Selectable>
                  {more === r.key && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <Selectable group="cards" order={order(i, 2)} style={size} className={quietButton} aria-label={`Edit: ${r.text}`} onSelect={() => setEditing({ key: r.key, text: r.text })}>
                        Change
                      </Selectable>
                      <Selectable
                        group="cards"
                        order={order(i, 3)}
                        style={size}
                        className={`${dangerQuietButton} ml-auto`}
                        aria-label={`Remove: ${r.text}`}
                        onSelect={() => {
                          update(r.key, { removed: true });
                          setMore(null);
                          // A removed line stays, struck through, with Put back: focus its Put back button.
                          refocus(`${id}-back-${r.key}`);
                        }}
                      >
                        Remove
                      </Selectable>
                    </div>
                  )}
                </LineBox>
              </>
            )}
          </li>
        ))}
      </ul>
      {!empty && (
        <p aria-live="polite" className="text-body">
          {count === 1 ? "1 line ticked." : `${count} lines ticked.`} {whatHappens(action.tier, device)}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        {!empty && (
          <Selectable
            group="cards"
            order={position * 1000 + 900}
            data-scan-group="cards"
            aria-describedby={`${id}-how${whyOff ? ` ${id}-why` : ""}`}
            style={size}
            className={`${primaryButton} max-sm:w-full`}
            disabled={!ticked.length || !!editing}
            onSelect={() => onApprove(action, token, ticked.map((r) => (r.edited ? { i: r.key, text: r.text } : { i: r.key })))}
          >
            {saveLabel}
          </Selectable>
        )}
        <Selectable group="cards" order={position * 1000 + 901} data-scan-group="cards" style={size} className={`${secondaryButton} max-sm:w-full`} onSelect={() => onDeny(action.id)}>
          {local ? "Don't save" : "Don't"}
        </Selectable>
      </div>
      {whyOff && (
        <p id={`${id}-why`} className="text-body">
          {whyOff}
        </p>
      )}
    </>
  );
}

const TAG_ICON = { you: Check, earlier: Check, notes: Notepad, added: Sparkle } as const;

function LineBox({ id, row, order, size, onToggle, children }: { id: string; row: Row; order: number; size: { minHeight: number }; onToggle: (on: boolean) => void; children?: ReactNode }) {
  const { register } = useSelectable<HTMLInputElement>({ group: "cards", order, label: row.text });
  const tag = row.edited ? "You changed this" : SOURCE_LABEL[row.source];
  // Only a reason that says something particular is shown; the bare "OnBeat wrote this" repeats the tag.
  const why = row.detail ? addedReason(row) : "";
  const Icon = row.edited ? Check : TAG_ICON[row.source];
  const warn = row.source === "added" && !row.edited;
  return (
    <div className="flex items-start gap-3">
      {/* A box drawn here (not the browser's), so it keeps a strong edge on the dark card too. */}
      <span className="relative mt-0.5 size-11 shrink-0">
        <input
          ref={register}
          id={id}
          type="checkbox"
          checked={row.ticked}
          onChange={(e) => onToggle(e.target.checked)}
          aria-describedby={`${id}-tag`}
          className="peer size-11 cursor-pointer appearance-none rounded-control border-2 border-ink bg-raised checked:bg-ink"
        />
        <Check aria-hidden="true" size={26} weight="bold" className="pointer-events-none absolute inset-0 m-auto hidden text-ground peer-checked:block" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <label htmlFor={id} style={size} className="flex w-full cursor-pointer items-center text-reply font-semibold break-words">
          {row.text}
        </label>
        <p id={`${id}-tag`} className={`flex items-start gap-1.5 text-label ${warn ? "font-bold" : "text-muted"}`}>
          <Icon aria-hidden="true" size={18} weight="bold" className="mt-0.5 shrink-0" />
          <span>
            {tag}
            {why && !row.edited ? `. ${why}` : "."}
          </span>
        </p>
        {children}
      </div>
    </div>
  );
}

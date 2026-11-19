"use client";

import { CalendarCheck, ChatText, NotePencil } from "@phosphor-icons/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { ScanRegion } from "@/harness/input/selectable";
import type { AgentSessionApi } from "@/harness/client/agent-client";
import type { ProposedAction } from "@/harness/agent/types";
import type { KeptLine } from "@/harness/policy/types";
import { ApprovalCard } from "./approval-card";
import { handoffSaid, openHandoff } from "./handoff";
import { conversationContext, pendingApprovals, toItems } from "./model";
import { AskPrepSheet } from "./ask-prep-sheet";
import { ReceiptCard } from "./receipt-card";
import { ScreenHeader } from "../screen-header";
import { useDocumentTitle } from "@/lib/use-document-title";
import { fieldLabel, hint, primaryButton, screenCard, secondaryButton, textArea } from "../ui";

export const OFFLINE_TEXT = "No internet. Scripts, words and Emergency still work.";
/** What the model says after a tool ran with nothing else: a tool name, not words for a person. */
/** After "Don't save" the model may say its tool failed: that reads like an error, and nothing went wrong. */
const FAILED_ECHO = /^\s*That didn't happen\.?\s*$/;
const TOOL_ECHO = /^\s*Done: [a-z_.]+\.?\s*$/;

/** Things to start with: the jobs the old assistant did, now done by the agent's own guides. */
const STARTERS = [
  { text: "Help me prepare for an appointment.", Icon: CalendarCheck },
  { text: "Help me update my notes.", Icon: NotePencil },
  { text: "Help me write a message.", Icon: ChatText },
] as const;

export const WORKING_TEXT = "OnBeat is working on it…";

/** A starter: full width, a 16 px inset, a 20 px icon and at least 56 px tall (its own class, not secondaryButton edited). */
const starterButton =
  "flex min-h-12 w-full items-center gap-3 rounded-control border-2 border-edge-strong bg-raised px-4 text-left text-body font-bold shadow-lift transition-[border-color] duration-150 hover:border-ink disabled:cursor-not-allowed disabled:opacity-60";

interface ConversationLine {
  speaker: "partner" | "user";
  text: string;
  untrusted?: boolean;
}

interface Props {
  session: AgentSessionApi;
  onClose: () => void;
  announce: (text: string) => void;
  /** The conversation on the main screen, given to the agent only when the person asks. */
  conversation?: ConversationLine[];
  /** Opens the person's scripts (the receipt for a saved script offers it). */
  onSeeScripts?: () => void;
}

const subscribeOnline = (fn: () => void) => {
  window.addEventListener("online", fn);
  window.addEventListener("offline", fn);
  return () => {
    window.removeEventListener("online", fn);
    window.removeEventListener("offline", fn);
  };
};
const isOnline = () => navigator.onLine !== false;

/** The Ask OnBeat screen. Receipts (opening the person's app, the record) are handled by AgentHost, not here. */
export function AskScreen(props: Props) {
  useDocumentTitle("Ask OnBeat");
  return (
    <ScanRegion group="composer">
      <AskBody {...props} />
    </ScanRegion>
  );
}

function AskBody({ session, onClose, announce, conversation, onSeeScripts }: Props) {
  const { events, status, send, approve, deny, stop, clear } = session;
  const { adaptation } = useCapacity();
  const online = useSyncExternalStore(subscribeOnline, isOnline, () => true);
  const [draft, setDraft] = useState("");
  const [withConversation, setWithConversation] = useState(false);
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  // After "Don't save": the line to say so, and the events from then on that must not add a stray "That didn't happen".
  const [notice, setNotice] = useState("");
  const [hideFrom, setHideFrom] = useState<number | null>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const busy = status === "running" || status === "waiting_approval";
  const offline = !online || status === "offline";
  const context = conversationContext(conversation ?? []);
  /** What the person last sent, given back to them if nothing came of it. */
  const lastSent = useRef("");

  useEffect(() => {
    headingRef.current?.focus();
  }, []);
  // After Don't save the card is gone: focus goes to the line that says what happened.
  useEffect(() => {
    if (notice) statusRef.current?.focus();
  }, [notice]);

  const items = toItems(events).filter((i) => {
    if (i.kind === "assistant" && TOOL_ECHO.test(i.text)) return false;
    if (hideFrom !== null && i.kind === "assistant" && FAILED_ECHO.test(i.text)) return Number(i.key.slice(1)) < hideFrom;
    return true;
  });
  const cards = pendingApprovals(events, answered, status === "waiting_approval");
  // When a receipt arrives the card that asked is gone: focus goes to the receipt.
  const receiptKeys = items.filter((i) => i.kind === "receipt").map((i) => i.key);
  const seenReceipts = useRef(receiptKeys.length);
  const lastReceipt = receiptKeys.at(-1);
  useEffect(() => {
    if (receiptKeys.length > seenReceipts.current && lastReceipt) document.getElementById(`ask-receipt-${lastReceipt}`)?.focus();
    seenReceipts.current = receiptKeys.length;
  }, [receiptKeys.length, lastReceipt]);

  // A turn that finishes is read out once; a question waiting for a yes is said as soon as it arrives.
  const lastStatus = useRef(status);
  const latest = useRef(items);
  useEffect(() => {
    latest.current = items;
  });
  useEffect(() => {
    const before = lastStatus.current;
    lastStatus.current = status;
    if (before === status) return;
    if (status === "waiting_approval") announce("Needs your OK.");
    else if (before === "running" && (status === "idle" || status === "error")) {
      const last = [...latest.current].reverse().find((i) => i.kind === "assistant" || i.kind === "note");
      if (last && "text" in last) announce(last.text.slice(0, 300));
      // The box can be below the fold after a long reply: bring it into view without moving focus (no keyboard pops up).
      requestAnimationFrame(() => boxRef.current?.scrollIntoView?.({ block: "nearest" }));
      // Failed, timed out or stopped with nothing back: the typed words come back, so nothing has to be
      // typed again (a Stop or time-out also takes the unanswered message out of the conversation).
      const items = latest.current;
      const failedAtOnce = status === "error" && items.at(-1)?.kind === "note" && items.at(-2)?.kind === "user";
      const lastUser = items.findLast((i) => i.kind === "user");
      const takenBack = !lastUser || lastUser.text !== lastSent.current;
      const text = lastSent.current;
      if ((failedAtOnce || takenBack) && text) setDraft((d) => d || text);
    }
  }, [status, announce]);

  const submit = (text: string) => {
    const t = text.trim();
    if (!t || busy) return;
    lastSent.current = t;
    setDraft("");
    setAnswered(new Set());
    setNotice("");
    setHideFrom(null);
    if (withConversation && context) send(t, { context: [context] });
    else send(t);
    setWithConversation(false);
  };

  const answer = (id: string) => setAnswered((s) => new Set(s).add(id));
  const onApprove = (a: ProposedAction, token: string, kept?: KeptLine[]) => {
    answer(a.id);
    approve(a, token, kept);
  };
  const restore = () => {
    const text = lastSent.current;
    if (text) setDraft((d) => d || text);
  };
  const cancel = () => {
    stop();
    restore();
    announce("Stopped. Nothing was sent.");
    boxRef.current?.focus();
  };
  const onDeny = (id: string) => {
    answer(id);
    deny(id);
    // Whatever the model says next about this is hidden: the person's own answer is the news.
    setHideFrom(events.length);
    setNotice("Not saved. Nothing changed.");
    announce("Okay. Not done.");
  };
  const newChat = () => {
    lastSent.current = "";
    clear();
    setAnswered(new Set());
    setNotice("");
    setHideFrom(null);
    announce("Started a new chat.");
    boxRef.current?.focus();
  };

  const size = { minHeight: adaptation.targetPx };
  const starters = STARTERS.slice(0, adaptation.options);
  const statusText = offline ? OFFLINE_TEXT : status === "running" ? WORKING_TEXT : status === "waiting_approval" ? "Waiting for your OK." : notice;
  // The chat list: an approval that is answered shows nothing, so it is left out (no empty gap).
  const shown = items.filter((i) => i.kind !== "approval" || cards.some((c) => c.action.id === i.action.id));
  const failed = status === "error" && items.at(-1)?.kind === "note";

  return (
    <section aria-labelledby="ask-heading" className={`${screenCard} flex max-w-3xl flex-col gap-6`}>
      <ScreenHeader id="ask-heading" title="Ask OnBeat" headingRef={headingRef}>
        <button type="button" className={secondaryButton} style={size} onClick={onClose}>
          Back
        </button>
      </ScreenHeader>

      {items.length === 0 ? (
        <div className="flex flex-col gap-4">
          <p className="max-w-[60ch] text-body">Tell OnBeat what you need. It asks you before it does anything, and you can stop it any time.</p>
          <div className="flex flex-col gap-3 sm:max-w-md" role="group" aria-label="Ideas to start with">
            {starters.map(({ text, Icon }) => (
              <button key={text} type="button" className={starterButton} style={{ minHeight: Math.max(56, adaptation.targetPx) }} disabled={busy} onClick={() => submit(text)}>
                <Icon size={20} aria-hidden="true" className="shrink-0" />
                {text}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <ol aria-label="Conversation with OnBeat" className="flex flex-col gap-4">
          {shown.map((item) => (
            <li key={item.key} className="flex flex-col gap-2">
              {item.kind === "user" && (
                <p className="text-body font-bold break-words whitespace-pre-wrap">
                  <span className="font-bold">You: </span>
                  {item.untrusted ? `Shared text: ${item.text}` : item.text}
                  {item.withContext && <span className={`${hint} block`}>With the conversation so far.</span>}
                </p>
              )}
              {item.kind === "assistant" && (
                <p className="text-body break-words whitespace-pre-wrap">
                  <span className="font-bold">OnBeat: </span>
                  {item.text}
                </p>
              )}
              {item.kind === "note" && <p className="text-body font-bold break-words">{item.text}</p>}
              {item.kind === "approval" && (
                <ApprovalCard action={item.action} token={item.token} position={cards.findIndex((c) => c.action.id === item.action.id)} onApprove={onApprove} onDeny={onDeny} />
              )}
              {item.kind === "prep" && (
                <AskPrepSheet
                  sheet={item.sheet}
                  onPrint={(text) => void openHandoff({ kind: "print", title: "Visit sheet", text }).then((r) => announce(handoffSaid(r)))}
                  onShare={(text) => void openHandoff({ kind: "share", title: "Visit sheet", text }).then((r) => announce(handoffSaid(r)))}
                />
              )}
              {item.kind === "receipt" && (
                <ReceiptCard id={`ask-receipt-${item.key}`} summary={item.summary} at={item.at} handoff={item.handoff} onOpen={(h) => void openHandoff(h).then((r) => announce(handoffSaid(r)))} onSeeScripts={item.tool === "script.prepare" ? onSeeScripts : undefined} />
              )}
            </li>
          ))}
        </ol>
      )}

      <p ref={statusRef} role="status" tabIndex={-1} className={statusText ? "text-body font-bold outline-none" : "sr-only"}>
        {statusText}
      </p>
      {failed && !busy && draft.trim() && (
        <div>
          <button type="button" className={secondaryButton} style={size} onClick={() => submit(draft)}>
            Try again
          </button>
        </div>
      )}

      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit(draft);
        }}
      >
        <label htmlFor="ask-message" className={fieldLabel}>
          What do you need?
        </label>
        <textarea
          id="ask-message"
          ref={boxRef}
          className={textArea}
          rows={2}
          maxLength={2000}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit(draft);
            }
          }}
        />
        {context && (
          <label style={size} className="flex min-h-12 items-center gap-3 text-body">
            <input type="checkbox" style={{ width: Math.max(24, adaptation.targetPx / 2), height: Math.max(24, adaptation.targetPx / 2) }} checked={withConversation} onChange={(e) => setWithConversation(e.target.checked)} />
            Include the conversation so far
          </label>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {status === "running" ? (
            // From the moment of Send, the same place holds a way to stop.
            <button type="button" className={`${primaryButton} max-sm:w-full`} style={{ minHeight: Math.max(56, adaptation.targetPx), minWidth: 160 }} onClick={cancel}>
              Cancel
            </button>
          ) : (
            <button type="submit" className={`${primaryButton} max-sm:w-full`} style={{ minHeight: Math.max(56, adaptation.targetPx) }} disabled={busy || offline || !draft.trim()}>
              Send
            </button>
          )}
          {events.length > 0 && (
            <button type="button" className={`${secondaryButton} max-sm:w-full`} style={size} onClick={newChat}>
              New chat
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useCapacity } from "@/harness/ability/capacity-context";
import { ScanRegion } from "@/harness/input/selectable";
import type { AgentSessionApi } from "@/harness/client/agent-client";
import type { ProposedAction } from "@/harness/agent/types";
import { appendLedger, hashText } from "@/harness/ledger/ledger";
import type { KeyValue } from "@/lib/profiles/kv";
import { ApprovalCard } from "./approval-card";
import { handoffSaid, openHandoff } from "./handoff";
import { conversationContext, ledgerText, pendingApprovals, toItems } from "./model";
import { ReceiptCard } from "./receipt-card";
import { fieldLabel, hint, primaryButton, quietButton, screenCard, secondaryButton, textArea } from "../ui";

export const OFFLINE_TEXT = "You're offline. Talk and your phrases still work.";

/** Things to start with: the jobs the old assistant did, now done by the agent's own guides. */
const STARTERS = ["Help me prepare for an appointment.", "Help me update my notes.", "Help me write a message."] as const;

interface ConversationLine {
  speaker: "partner" | "user";
  text: string;
  untrusted?: boolean;
}

interface Props {
  profileId: string;
  session: AgentSessionApi;
  onClose: () => void;
  announce: (text: string) => void;
  /** The conversation on the main screen, given to the agent only when the person asks. */
  conversation?: ConversationLine[];
  /** Where the record is kept; the browser's own by default. */
  ledgerKv?: KeyValue;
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

export function AskScreen({ profileId, session, onClose, announce, conversation, ledgerKv }: Props) {
  const { events, status, send, approve, deny, clear } = session;
  const { adaptation } = useCapacity();
  const online = useSyncExternalStore(subscribeOnline, isOnline, () => true);
  const [draft, setDraft] = useState("");
  const [withConversation, setWithConversation] = useState(false);
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const headingRef = useRef<HTMLHeadingElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  /** Actions the person said yes to here, so their receipts open the handoff and join the record. */
  const approved = useRef(new Map<string, ProposedAction>());
  const handled = useRef(new Set<string>());
  const busy = status === "running" || status === "waiting_approval";
  const offline = !online || status === "offline";
  const context = conversationContext(conversation ?? []);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const items = toItems(events);
  const cards = pendingApprovals(events, answered, status === "waiting_approval");

  // A receipt for something approved here: open the person's app, and add it to their record.
  useEffect(() => {
    for (const e of events) {
      if (e.t !== "receipt" || handled.current.has(e.actionId)) continue;
      const action = approved.current.get(e.actionId);
      if (!action) continue;
      handled.current.add(e.actionId);
      if (e.handoff) void openHandoff(e.handoff).then((r) => announce(handoffSaid(r)));
      else announce(`Done. ${e.summary}`);
      const text = ledgerText(action);
      void hashText(text)
        .then((textHash) => appendLedger(profileId, { at: e.at, kind: "action", how: "agent-approved", aiDrafted: true, tool: e.tool, textHash, text }, ledgerKv))
        .catch(() => announce("Couldn't add this to your record."));
    }
  }, [events, profileId, ledgerKv, announce]);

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
    }
  }, [status, announce]);

  const submit = (text: string) => {
    const t = text.trim();
    if (!t || busy) return;
    setDraft("");
    setAnswered(new Set());
    if (withConversation && context) send(t, { context: [context] });
    else send(t);
    setWithConversation(false);
  };

  const answer = (id: string) => setAnswered((s) => new Set(s).add(id));
  const onApprove = (a: ProposedAction, token: string) => {
    approved.current.set(a.id, a);
    answer(a.id);
    approve(a, token);
  };
  const onDeny = (id: string) => {
    answer(id);
    deny(id);
    announce("Okay. Not done.");
  };
  const newChat = () => {
    clear();
    setAnswered(new Set());
    announce("Started a new chat.");
    boxRef.current?.focus();
  };

  const size = { minHeight: adaptation.targetPx };
  const starters = STARTERS.slice(0, adaptation.options);
  const statusText = offline ? OFFLINE_TEXT : status === "running" ? "OnBeat is working on it." : status === "waiting_approval" ? "Waiting for your OK." : "";

  return (
    <ScanRegion group="composer">
    <section aria-labelledby="ask-heading" className={`${screenCard} flex max-w-3xl flex-col gap-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="ask-heading" ref={headingRef} tabIndex={-1} className="text-caption font-bold text-balance">
          Ask OnBeat
        </h2>
        <div className="flex flex-wrap gap-3">
          {events.length > 0 && (
            <button type="button" className={quietButton} style={size} onClick={newChat}>
              New chat
            </button>
          )}
          <button type="button" className={secondaryButton} style={size} onClick={onClose}>
            Back
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col gap-4">
          <p className="max-w-[60ch] text-body">Tell OnBeat what you need. It asks you before it does anything, and you can stop it any time.</p>
          <div className="flex flex-col gap-3 sm:max-w-md" role="group" aria-label="Ideas to start with">
            {starters.map((s) => (
              <button key={s} type="button" className={`${secondaryButton} text-left`} style={size} disabled={busy} onClick={() => submit(s)}>
                {s}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <ol aria-label="Conversation with OnBeat" className="flex flex-col gap-4">
          {items.map((item) => (
            <li key={item.key} className="flex flex-col gap-2">
              {item.kind === "user" && (
                <p className="text-body font-semibold break-words whitespace-pre-wrap">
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
              {item.kind === "approval" && cards.some((c) => c.action.id === item.action.id) && (
                <ApprovalCard action={item.action} token={item.token} position={cards.findIndex((c) => c.action.id === item.action.id)} onApprove={onApprove} onDeny={onDeny} />
              )}
              {item.kind === "receipt" && (
                <ReceiptCard summary={item.summary} at={item.at} handoff={item.handoff} onOpen={(h) => void openHandoff(h).then((r) => announce(handoffSaid(r)))} />
              )}
            </li>
          ))}
        </ol>
      )}

      <p role="status" className="min-h-[1.875rem] text-body text-muted">
        {statusText}
      </p>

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
          <label className="flex min-h-12 items-center gap-3 text-body">
            <input type="checkbox" className="size-6" checked={withConversation} onChange={(e) => setWithConversation(e.target.checked)} />
            Include the conversation so far
          </label>
        )}
        <div>
          <button type="submit" className={primaryButton} style={size} disabled={busy || !draft.trim()}>
            Send
          </button>
        </div>
      </form>
    </section>
    </ScanRegion>
  );
}

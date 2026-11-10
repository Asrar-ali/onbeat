"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Handoff, ProposedAction } from "@/harness/agent/types";
import { useAgentSession, type AgentSessionApi, type AgentSessionDeps } from "@/harness/client/agent-client";
import { appendLedgerEvent } from "@/harness/ledger/events";
import { appendLedger, hashText } from "@/harness/ledger/ledger";
import type { KeptLine } from "@/harness/policy/types";
import type { EpisodeLine } from "@/harness/memory/episodes";
import type { MemoryStore } from "@/lib/memory/store";
import type { KeyValue } from "@/lib/profiles/kv";
import { handoffSaid, openHandoff } from "./handoff";
import { ledgerText } from "./model";

/** What the screen needs from the agent: its conversation, and a handoff waiting for a tap. */
export interface AgentHostState {
  session: AgentSessionApi;
  /** Something the person approved that could not be opened without a tap (they left the Ask screen first). */
  offer: Handoff | null;
  openOffer: () => void;
  dismissOffer: () => void;
}

/** Tools that change what the person has saved: the screen's notes, phrases and cached replies are stale after them. */
const CHANGING_TOOLS = new Set(["phrase.save", "notes.propose"]);

interface Props {
  profileId: string;
  memory: () => Promise<MemoryStore>;
  /** Off the record: the conversation is not kept on this device and approved actions are not added to the record. */
  offTheRecord: boolean;
  /** The Ask screen is showing, so an approved handoff can open straight away. */
  autoOpen: boolean;
  announce: (text: string) => void;
  /** Notes or phrases were changed by the agent. */
  onChanged?: () => void;
  /** The situation pack picked on the conversation screen, by id. */
  pack?: string;
  /** The Ask conversation ended (New chat): what the person typed in it, never a document's text. Not called off the record. */
  onEnd?: (lines: EpisodeLine[]) => void;
  onState: (state: AgentHostState | null) => void;
  /** Replaces the browser's own storage and network (tests). */
  deps?: Partial<AgentSessionDeps>;
  ledgerKv?: KeyValue;
}

/**
 * The agent's conversation and what must keep happening whether or not the Ask screen is open: a
 * receipt for something the person approved opens their app (or offers to) and joins their record,
 * even if they went Back while it ran. Loaded the first time Ask OnBeat is opened; renders nothing.
 */
export function AgentHost({ profileId, memory, offTheRecord, autoOpen, announce, onChanged, pack, onEnd, onState, deps, ledgerKv }: Props) {
  const latest = useRef({ offTheRecord, autoOpen, announce, onChanged, pack, onEnd });
  useEffect(() => {
    latest.current = { offTheRecord, autoOpen, announce, onChanged, pack, onEnd };
  });

  const session = useAgentSession(profileId, {
    memory,
    shouldPersist: () => !latest.current.offTheRecord,
    pack: () => latest.current.pack,
    onClientTool: (tool, result) => {
      if (result.ok && CHANGING_TOOLS.has(tool)) latest.current.onChanged?.();
    },
    onEnd: (lines) => {
      if (!latest.current.offTheRecord) latest.current.onEnd?.(lines);
    },
    ...deps,
  });

  /** Actions the person said yes to, so their receipts open the handoff and join the record. */
  const approved = useRef(new Map<string, { action: ProposedAction; offTheRecord: boolean; kept?: string[] }>());
  const handled = useRef(new Set<string>());
  const [offer, setOffer] = useState<Handoff | null>(null);

  const { approve: approveInSession } = session;
  const approve = useCallback(
    (a: ProposedAction, token: string, kept?: KeptLine[]) => {
      // Whether it goes in the record, and which lines, is decided now, when the person said yes.
      const words = kept?.map((k) => k.text ?? a.items?.[k.i]?.text ?? "");
      approved.current.set(a.id, { action: a, offTheRecord: latest.current.offTheRecord, kept: words });
      approveInSession(a, token, kept);
    },
    [approveInSession],
  );

  useEffect(() => {
    for (const e of session.events) {
      if (e.t !== "receipt" || handled.current.has(e.actionId)) continue;
      const entry = approved.current.get(e.actionId);
      if (!entry) continue;
      handled.current.add(e.actionId);
      const say = latest.current.announce;
      if (e.handoff) {
        const handoff = e.handoff;
        if (latest.current.autoOpen) void openHandoff(handoff).then((r) => say(handoffSaid(r)));
        else {
          // Not on the Ask screen: an app opening by itself may be blocked, so the person is asked to tap.
          setOffer(handoff);
          say("Your message is ready.");
        }
      } else say(`Done. ${e.summary}`);
      // Off the record when it was approved: nothing is added to the record.
      if (entry.offTheRecord) continue;
      // Only the lines the person kept, never the ones they left unticked.
      const text = entry.kept ? entry.kept.join("\n") : ledgerText(entry.action);
      void hashText(text)
        .then((textHash) => appendLedger(profileId, { at: e.at, kind: "action", how: "agent-approved", aiDrafted: true, tool: e.tool, textHash, text }, ledgerKv))
        .catch(() => say("Couldn't add this to your record."));
    }
  }, [session.events, profileId, ledgerKv]);

  const openOffer = useCallback(() => {
    if (!offer) return;
    void openHandoff(offer).then((r) => latest.current.announce(handoffSaid(r)));
    setOffer(null);
  }, [offer]);
  const dismissOffer = useCallback(() => setOffer(null), []);

  const { events, status, send, deny: denyInSession, stop, clear } = session;
  // Saying no is counted (a time, nothing else) for the session summary, unless off the record.
  const deny = useCallback(
    (id: string) => {
      if (!latest.current.offTheRecord) void appendLedgerEvent(profileId, { at: Date.now(), event: "declined" }, ledgerKv).catch(() => {});
      denyInSession(id);
    },
    [denyInSession, profileId, ledgerKv],
  );
  useEffect(() => {
    onState({ session: { events, status, send, approve, deny, stop, clear }, offer, openOffer, dismissOffer });
  }, [events, status, send, approve, deny, stop, clear, offer, openOffer, dismissOffer, onState]);
  useEffect(() => () => onState(null), [onState]);
  return null;
}

import { useCallback } from "react";
import { appendLedger, hashText, type LedgerEntry } from "@/harness/ledger/ledger";
import type { KeyValue } from "@/lib/profiles/kv";
import type { Reply } from "@/lib/types";

/**
 * How a spoken line was chosen, for the ledger: a reaction, floor line or phrase is "quick", a line that is
 * one of the replies on screen is "picked" (and AI-drafted when the model wrote it), anything else was typed.
 */
export function ledgerHow(opts: { isReaction?: boolean; quick?: boolean } | undefined, text: string, shownReplies: readonly Reply[]): Pick<LedgerEntry, "how" | "aiDrafted"> {
  if (opts?.isReaction || opts?.quick) return { how: "quick", aiDrafted: false };
  const reply = shownReplies.find((r) => r.text.trim() === text.trim());
  return reply ? { how: "picked", aiDrafted: reply.source === "model" } : { how: "typed", aiDrafted: false };
}

/**
 * Records every spoken conversation line in the ledger (UX-16): when, how it was chosen and whether the AI
 * drafted it, with a hash of the words. The words themselves only when "keep my words" is on, which the ledger
 * checks. Nothing is recorded off the record, or with no saved profile to keep it under.
 */
export function useSpokenLedger({ profileId, offTheRecord, kv }: { profileId: string | null; offTheRecord: boolean; kv?: KeyValue }) {
  return useCallback(
    (text: string, how: Pick<LedgerEntry, "how" | "aiDrafted">, replyMs?: number) => {
      if (!profileId || offTheRecord) return;
      void hashText(text)
        .then((textHash) => appendLedger(profileId, { at: Date.now(), kind: "spoken", ...how, textHash, text, ...(replyMs === undefined ? {} : { replyMs }) }, kv))
        .catch(() => {});
    },
    [profileId, offTheRecord, kv],
  );
}

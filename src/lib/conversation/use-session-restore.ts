import { useEffect, useRef, type Dispatch } from "react";
import type { Turn } from "@/lib/types";
import { clearSession, loadSession, saveSession } from "./restore";
import type { ConversationAction, ConversationState } from "./reducer";

/** A save waits this long after the last change, so a burst of lines is written once. */
export const SAVE_DEBOUNCE_MS = 300;

interface Options {
  /** Who the conversation is with (a profile, or a demo); null while none is open. */
  profileId: string | null;
  state: Pick<ConversationState, "turns" | "placeId" | "partnerId">;
  dispatch: Dispatch<ConversationAction>;
  /** Off the record: nothing is written, and what was saved is removed. */
  offTheRecord: boolean;
  /** Whether a note still exists, so a deleted place or person is not picked again. */
  hasNote: (id: string) => boolean;
  /** Called with the lines put back, before they show, so they are not treated as new. */
  onRestored?: (turns: Turn[]) => void;
}

/**
 * Keeps the conversation (lines, place and person) for a reload of this tab, for RESTORE_TTL_MS,
 * and puts it back when the same profile opens again. Never writes while off the record, and lines
 * said off the record are left out even after going back on the record.
 */
export function useSessionRestore({ profileId, state, dispatch, offTheRecord, hasNote, onRestored }: Options): { discard: () => void } {
  // The latest values, read by the effects below that must not run again when only these change.
  const latest = useRef({ offTheRecord, hasNote, onRestored });
  useEffect(() => {
    latest.current = { offTheRecord, hasNote, onRestored };
  });

  /** The profile whose saved conversation has been looked for: nothing is written before that. */
  const restoredFor = useRef<string | null>(null);
  useEffect(() => {
    if (profileId === null) return;
    const { offTheRecord: off, hasNote: known, onRestored: restored } = latest.current;
    const snap = off ? null : loadSession(Date.now());
    if (snap && snap.profileId === profileId && (snap.lines.length || snap.placeId || snap.partnerId)) {
      const turns: Turn[] = snap.lines.map((l) => ({ id: crypto.randomUUID(), speaker: l.who, text: l.text, at: l.at, ...(l.via ? { via: l.via, untrusted: true as const } : {}) }));
      restored?.(turns);
      dispatch({
        type: "restore",
        turns,
        placeId: snap.placeId && known(snap.placeId) ? snap.placeId : undefined,
        partnerId: snap.partnerId && known(snap.partnerId) ? snap.partnerId : undefined,
      });
    }
    restoredFor.current = profileId;
  }, [profileId, dispatch]);

  // What each line said while on the record. A line first shown off the record is never written; one said on
  // the record keeps its on-the-record text if off-the-record speech then carries it on (partner lines can grow).
  const onRecordText = useRef(new Map<string, string>());
  const offRecord = useRef(new Set<string>());
  /** Lines carried on off the record after being said on it: they keep their last on-the-record text for good. */
  const tainted = useRef(new Set<string>());
  const lastSeen = useRef(new Map<string, string>());
  useEffect(() => {
    if (state.turns.length === 0) {
      onRecordText.current.clear();
      offRecord.current.clear();
      tainted.current.clear();
      lastSeen.current.clear();
    }
    for (const t of state.turns) {
      // Only a change is judged, by the setting as it was when the change came: going back on the record
      // does not make words said off it count.
      if (lastSeen.current.get(t.id) === t.text) continue;
      lastSeen.current.set(t.id, t.text);
      if (offRecord.current.has(t.id) || tainted.current.has(t.id)) continue;
      if (!offTheRecord) onRecordText.current.set(t.id, t.text);
      else if (onRecordText.current.has(t.id)) tainted.current.add(t.id);
      else offRecord.current.add(t.id);
    }
  }, [state.turns, offTheRecord]);

  useEffect(() => {
    if (offTheRecord) clearSession();
  }, [offTheRecord]);

  // Called when a save fires, and it uses the latest render, so a save started before the restore landed
  // still writes what is on screen now. Nothing is written before the saved conversation was looked for.
  /** The profile whose conversation was thrown away (deleted): nothing more is written for it. */
  const discarded = useRef<string | null>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const write = useRef(() => {});
  useEffect(() => {
    write.current = () => {
      if (profileId === null || restoredFor.current !== profileId || discarded.current === profileId || offTheRecord) return;
      const lines = state.turns
        .filter((t) => onRecordText.current.has(t.id))
        .map((t) => ({ who: t.speaker, text: onRecordText.current.get(t.id)!, at: t.at, ...(t.via ? { via: t.via, untrusted: true as const } : {}) }));
      // Nothing worth keeping (a cleared conversation, no place or person): leave nothing behind.
      if (lines.length === 0 && !state.placeId && !state.partnerId) clearSession();
      else saveSession({ v: 1, savedAt: 0, profileId, placeId: state.placeId, partnerId: state.partnerId, lines }, Date.now());
    };
  });

  useEffect(() => {
    if (profileId === null || offTheRecord) return;
    const timer = setTimeout(() => write.current(), SAVE_DEBOUNCE_MS);
    pending.current = timer;
    return () => clearTimeout(timer);
  }, [profileId, offTheRecord, state.turns, state.placeId, state.partnerId]);

  // A reload can come inside the debounce: write at once when the page is going away.
  useEffect(() => {
    const flush = () => write.current();
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);

  return {
    /** Throws the saved conversation away and stops saving this profile's, including a write already waiting. */
    discard: () => {
      clearTimeout(pending.current);
      discarded.current = profileId;
      clearSession();
    },
  };
}

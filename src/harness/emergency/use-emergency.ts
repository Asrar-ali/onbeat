"use client";

import { useCallback, useEffect, useState } from "react";
import type { KeyValue } from "@/lib/profiles/kv";
import { normalizeEmergency, readEmergency, saveEmergency, type EmergencyCard } from "./store";

const DEFAULT_CARD = normalizeEmergency(null);

/** The longest the button waits for the saved card. */
export const READ_WAIT_MS = 1500;

/**
 * The open profile's emergency card. It starts as the plain default and is replaced as soon as the
 * saved one is read, so the button is never without words. With no profile (the demo) it stays the
 * default and `save` is undefined. `save` rejects when the card could not be stored.
 *
 * `ready` is false only while the profile's own card is being read, so the button waits for it rather than
 * speak the default over what the person wrote. It turns true after READ_WAIT_MS whatever happens: a
 * storage that never answers must not leave the button dead.
 *
 * `loaded` is true only once the stored card has really been read for this profile. It is what an editor waits
 * for: `ready` can be true while the card in hand is still the default, and saving from that would overwrite
 * what the person wrote. It stays false if storage cannot be read, and with no profile.
 */
export function useEmergencyCard(
  profileId: string | null,
  kv?: KeyValue,
): { card: EmergencyCard; ready: boolean; loaded: boolean; failed: boolean; retry: () => void; save: ((card: EmergencyCard) => Promise<void>) | undefined } {
  // Which profile the card in state belongs to, so a stale one is never shown for another profile. `read` is false when it could not be read.
  const [loaded, setLoaded] = useState<{ id: string | null; card: EmergencyCard; read: boolean; failed?: boolean }>({ id: null, card: DEFAULT_CARD, read: false });
  /** The profile whose wait ran out. */
  /** Bumped to read again after a failed read. */
  const [attempt, setAttempt] = useState(0);
  const [gaveUp, setGaveUp] = useState<string | null>(null);

  useEffect(() => {
    if (!profileId) return;
    let current = true;
    void readEmergency(profileId, kv).then(
      (card) => {
        if (current) setLoaded({ id: profileId, card, read: true });
      },
      () => {
        // The button still gets the default; the editor does not open on it.
        if (current) setLoaded({ id: profileId, card: DEFAULT_CARD, read: false, failed: true });
      },
    );
    const timer = setTimeout(() => current && setGaveUp(profileId), READ_WAIT_MS);
    return () => {
      current = false;
      clearTimeout(timer);
      setGaveUp(null);
    };
  }, [profileId, kv, attempt]);

  const retry = useCallback(() => {
    setAttempt((n) => n + 1);
  }, []);

  const save = useCallback(
    async (card: EmergencyCard) => {
      if (!profileId) return;
      const next = normalizeEmergency(card);
      // The new words are used at once. If the device cannot keep them, this rejects so the screen can say so.
      setLoaded({ id: profileId, card: next, read: true });
      await saveEmergency(profileId, next, kv);
    },
    [profileId, kv],
  );

  const mine = profileId !== null && loaded.id === profileId;
  return { card: mine ? loaded.card : DEFAULT_CARD, ready: profileId === null || mine || gaveUp === profileId, loaded: mine && loaded.read, failed: mine && !!loaded.failed, retry, save: profileId ? save : undefined };
}

"use client";

import { useCallback, useEffect, useState } from "react";
import type { KeyValue } from "@/lib/profiles/kv";
import { loadEmergency, normalizeEmergency, saveEmergency, type EmergencyCard } from "./store";

const DEFAULT_CARD = normalizeEmergency(null);

/**
 * The open profile's emergency card. It starts as the plain default and is replaced as soon as the
 * saved one is read, so the button is never without words. With no profile (the demo) it stays the
 * default and `save` is undefined. `save` rejects when the card could not be stored.
 */
export function useEmergencyCard(profileId: string | null, kv?: KeyValue): { card: EmergencyCard; ready: boolean; save: ((card: EmergencyCard) => Promise<void>) | undefined } {
  // Which profile the card in state belongs to, so a stale one is never shown for another profile.
  const [loaded, setLoaded] = useState<{ id: string | null; card: EmergencyCard }>({ id: null, card: DEFAULT_CARD });

  useEffect(() => {
    if (!profileId) return;
    let current = true;
    void loadEmergency(profileId, kv).then((card) => {
      if (current) setLoaded({ id: profileId, card });
    });
    return () => {
      current = false;
    };
  }, [profileId, kv]);

  const save = useCallback(
    async (card: EmergencyCard) => {
      if (!profileId) return;
      const next = normalizeEmergency(card);
      // The new words are used at once. If the device cannot keep them, this rejects so the screen can say so.
      setLoaded({ id: profileId, card: next });
      await saveEmergency(profileId, next, kv);
    },
    [profileId, kv],
  );

  const mine = profileId !== null && loaded.id === profileId;
  return { card: mine ? loaded.card : DEFAULT_CARD, ready: mine, save: profileId ? save : undefined };
}

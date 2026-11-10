"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Turn } from "@/lib/types";
import { createRoom, endRoom, endRoomOnLeave, listenFromPartner, PartnerPublisher } from "./client";
import { partnerLink, typedByLabel, type CreatedRoom } from "./protocol";

export type PartnerRoomStatus = "off" | "starting" | "live" | "error";

interface Options {
  turns: Turn[];
  /** What the other person has said so far in the turn they are still speaking. */
  partial: string;
  /** What the person is typing now. Only the fact that they are typing is shared. */
  typed: string;
  /** Off the record: nothing is shared, and what is said meanwhile is never shared later. */
  offTheRecord: boolean;
  /** Who the person is talking with, when they have picked someone; labels what the other person types. */
  partnerName?: string;
  /** The name of the person sharing (the open profile's name). It goes in the link's fragment, so the other person's page can say who is sharing. */
  ownerName?: string;
  /** Whose conversation this is (the open profile); sharing ends when it changes. */
  ownerKey?: string | null;
  /** A line the other person typed on their phone, with its label. */
  onTyped: (text: string, label: string) => void;
}

/**
 * The person's side of the partner view while a room is open: shares the other person's captions,
 * the lines the person says and a typing signal, and hands back what the other person types.
 * Words said before sharing began, and words said off the record, are never shared.
 */
export function usePartnerRoom({ turns, partial, typed, offTheRecord, partnerName, ownerName, ownerKey = null, onTyped }: Options) {
  const [status, setStatus] = useState<PartnerRoomStatus>("off");
  // The room, with whose conversation it was made for: another profile's conversation is never shown in it.
  const [held, setHeld] = useState<{ room: CreatedRoom; owner: string | null } | null>(null);
  const room = held && held.owner === ownerKey ? held.room : null;
  const [message, setMessage] = useState<string | null>(null);
  const publisher = useRef<PartnerPublisher | null>(null);
  const stopListening = useRef<(() => void) | null>(null);
  /** Turns already looked at: shared or not, they are never shared later. */
  const seen = useRef(new Set<string>());
  const lastCaption = useRef("");
  /** Whether the other person's page has been told that sharing is paused. */
  const pausedTold = useRef(false);

  const heard = turns.findLast((t) => t.speaker === "partner" && !t.untrusted)?.text ?? "";
  const captionText = partial || heard;

  const latest = useRef({ turns, captionText, partnerName, ownerKey, offTheRecord, onTyped });
  useEffect(() => {
    latest.current = { turns, captionText, partnerName, ownerKey, offTheRecord, onTyped };
  });

  const teardown = useCallback(() => {
    stopListening.current?.();
    stopListening.current = null;
    publisher.current?.close();
    publisher.current = null;
  }, []);

  const start = useCallback(async () => {
    if (publisher.current || status === "starting") return;
    setStatus("starting");
    setMessage(null);
    let made: CreatedRoom;
    try {
      made = await createRoom();
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : "Couldn't start sharing.");
      return;
    }
    seen.current = new Set(latest.current.turns.map((t) => t.id));
    lastCaption.current = latest.current.captionText;
    pausedTold.current = false;
    publisher.current = new PartnerPublisher(made, {
      onEnded: () => {
        teardown();
        setHeld(null);
        setStatus("off");
        setMessage("Sharing has ended.");
      },
      onError: () => setMessage("Some words may not have reached their phone."),
    });
    stopListening.current = listenFromPartner(made, {
      // Off the record, what the other person types is dropped: it never reaches the thread.
      onLine: (text) => {
        if (!latest.current.offTheRecord) latest.current.onTyped(text, typedByLabel(latest.current.partnerName));
      },
      onEnded: () => {
        teardown();
        setHeld(null);
        setStatus("off");
        setMessage("Sharing has ended.");
      },
    });
    setHeld({ room: made, owner: latest.current.ownerKey });
    setStatus("live");
  }, [status, teardown]);

  const stop = useCallback(async () => {
    const current = room;
    teardown();
    setHeld(null);
    setStatus("off");
    setMessage(null);
    if (current) await endRoom(current);
  }, [room, teardown]);

  // First, so that going off the record drops what is waiting before anything below can queue more.
  // The other person's page is told, with no words, that sharing is paused and when it is back.
  useEffect(() => {
    const p = publisher.current;
    if (!p || !room) return;
    if (offTheRecord) {
      p.pause();
      if (!pausedTold.current) {
        pausedTold.current = true;
        void p.sendPaused(true);
      }
    } else {
      p.resume();
      if (pausedTold.current) {
        pausedTold.current = false;
        void p.sendPaused(false);
      }
    }
  }, [offTheRecord, room]);

  useEffect(() => {
    const p = publisher.current;
    if (!p || !room) return;
    // While off the record the caption is noted but not sent, so it is not sent when going back on.
    if (captionText === lastCaption.current) return;
    lastCaption.current = captionText;
    if (!offTheRecord) p.caption(captionText);
  }, [captionText, room, offTheRecord]);

  useEffect(() => {
    const p = publisher.current;
    if (!p || !room) return;
    for (const t of turns) {
      if (seen.current.has(t.id)) continue;
      seen.current.add(t.id);
      if (t.speaker === "user" && !offTheRecord) p.spoken(t.text);
    }
  }, [turns, room, offTheRecord]);

  useEffect(() => {
    if (!room || offTheRecord || typed.trim() === "") return;
    publisher.current?.typing();
  }, [typed, room, offTheRecord]);

  // A different profile is a different conversation: the room is ended, not carried over.
  useEffect(() => {
    if (!held || held.owner === ownerKey) return;
    teardown();
    void endRoom(held.room);
  }, [held, ownerKey, teardown]);

  // The room is closed when the page goes away; it also ends by itself after two hours.
  useEffect(() => {
    if (!room) return;
    // A page kept for the back button (persisted) may come back, so its room stays.
    const leave = (e: PageTransitionEvent) => {
      if (!e.persisted) endRoomOnLeave(room);
    };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [room]);

  useEffect(() => teardown, [teardown]);

  return {
    status: status === "live" && !room ? ("off" as const) : status,
    message: room || status !== "live" ? message : null,
    code: room?.code ?? null,
    link: room ? partnerLink(window.location.origin, room, ownerName) : null,
    expiresAt: room?.expiresAt ?? null,
    start,
    stop,
  };
}

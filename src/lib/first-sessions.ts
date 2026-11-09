"use client";

import { useSyncExternalStore } from "react";

const COUNT_KEY = "onbeat:sessions";
const SEEN_KEY = "onbeat:session-counted";

/** How many sessions have been opened on this device, counting this one once however often the page is reloaded. Storage can be blocked: then it is 0. */
export function countThisSession(): number {
  try {
    const before = Number(localStorage.getItem(COUNT_KEY)) || 0;
    if (sessionStorage.getItem(SEEN_KEY)) return before;
    sessionStorage.setItem(SEEN_KEY, "1");
    localStorage.setItem(COUNT_KEY, String(before + 1));
    return before + 1;
  } catch {
    return 0;
  }
}

let counted: number | null = null;
const subscribe = () => () => {};

/** True during a person's first `n` sessions on this device: for a label that teaches an icon, then steps aside. False on the server and until the page has hydrated. */
export function useFirstSessions(n: number): boolean {
  return useSyncExternalStore(
    subscribe,
    () => {
      counted ??= countThisSession();
      return counted > 0 && counted <= n;
    },
    () => false,
  );
}

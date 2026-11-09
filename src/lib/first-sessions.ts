"use client";

import { useEffect, useSyncExternalStore } from "react";

const COUNT_KEY = "onbeat:sessions";
const SEEN_KEY = "onbeat:session-counted";

/**
 * How many sessions this device has opened, this one included, without writing anything: a session already counted
 * (this tab's session storage says so) is not added again. Storage can be blocked: then it is 0.
 */
export function peekSessions(): number {
  try {
    const before = Number(localStorage.getItem(COUNT_KEY)) || 0;
    return sessionStorage.getItem(SEEN_KEY) ? before : before + 1;
  } catch {
    return 0;
  }
}

/** Counts this session, once however often the page is reloaded in it. Returns the same number `peekSessions` gave before. */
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

const subscribe = () => () => {};

/**
 * Whether this is one of a person's first `n` sessions on this device: for a label that teaches an icon, then steps aside.
 * `null` on the server and until the page has hydrated (the label's room is kept meanwhile, so nothing shifts); then true or false.
 * The count is read without writing, and written once, in an effect.
 */
export function useFirstSessions(n: number): boolean | null {
  const first = useSyncExternalStore(
    subscribe,
    () => {
      const seen = peekSessions();
      return seen > 0 && seen <= n;
    },
    () => null,
  );
  useEffect(() => {
    countThisSession();
  }, []);
  return first;
}

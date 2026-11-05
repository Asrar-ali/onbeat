import { useSyncExternalStore } from "react";

/** Shown while the browser has no connection (UX-17). Only what still works is named. */
export const NO_INTERNET_NOTICE = "No internet. Scripts, words and Emergency still work.";

function subscribe(onChange: () => void) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

/** Whether the browser says it is online. Assumed online on the server and where it can't tell. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, () => navigator.onLine !== false, () => true);
}

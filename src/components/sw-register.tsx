"use client";

import { useEffect } from "react";

const WORKER = "/sw.js";
/** How long after the page is up the worker is asked to keep the pages about OnBeat. */
export const PRECACHE_DELAY_MS = 4000;
/** How long after the page is up the worker is asked to keep the files of the screens that load on demand (Ask OnBeat). After the pages above. */
export const LAZY_SCREENS_DELAY_MS = 9000;

/** Skipped for someone who asked the browser to save data. */
function savingData(): boolean {
  return Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);
}

/**
 * Registers the offline worker (public/sw.js) in a production build, where the browser has
 * service workers. Anywhere else it does nothing, and a failure to register is not an error:
 * the app works the same, it just won't reload offline.
 */
export async function setUpOfflineShell(signal?: AbortSignal): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  // The other person's page in the partner view: it is not the app, and its address holds a key that must not be stored.
  if (location.pathname.startsWith("/p/")) return;
  const workers = navigator.serviceWorker;
  try {
    if (process.env.NODE_ENV !== "production") {
      // A worker left from a production run on this address would keep serving old files to the dev server.
      for (const registration of await workers.getRegistrations()) {
        if (registration.active && new URL(registration.active.scriptURL).pathname === WORKER) await registration.unregister();
      }
      return;
    }
    // Wait for the page's own downloads to finish, so the worker doesn't compete with them.
    if (document.readyState !== "complete") await new Promise((resolve) => window.addEventListener("load", resolve, { once: true }));
    await workers.register(WORKER, { scope: "/", updateViaCache: "none" });
    const { active } = await workers.ready;
    // The first visit loaded the page before the worker took over; tell it what that was.
    const assets = performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((name) => name.startsWith(location.origin + "/"));
    active?.postMessage({ type: "warm", page: location.pathname + location.search, assets });
    // The pages about OnBeat are kept too, once the page has been quiet for a while: that is not part of getting started.
    // Nothing is sent once the page's part is gone (the component unmounted).
    const later = (ms: number, message: Record<string, unknown>) => {
      const timer = setTimeout(() => active?.postMessage(message), ms);
      signal?.addEventListener("abort", () => clearTimeout(timer), { once: true });
    };
    if (signal?.aborted) return;
    later(PRECACHE_DELAY_MS, { type: "precache" });
    // Then the files of the screens that load only when opened (Ask OnBeat), so they open offline too. The worker reads
    // the scripts this page loaded, so files left by older builds are not followed.
    if (!savingData()) later(LAZY_SCREENS_DELAY_MS, { type: "lazy", assets });
  } catch {
    // Offline support is a bonus.
  }
}

export function SwRegister() {
  useEffect(() => {
    const stop = new AbortController();
    void setUpOfflineShell(stop.signal);
    return () => stop.abort();
  }, []);
  return null;
}

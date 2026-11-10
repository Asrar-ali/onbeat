import { fetchWithSession } from "@/lib/session-client";

let asked = false;

/**
 * Asks the server to load the local language model, so the first reply does not wait for it. Sent
 * once per page load, with no text. A failure is ignored: with no local model, or an offline page,
 * there is nothing to wake.
 */
export function warmLanguageModel(): void {
  if (asked) return;
  asked = true;
  fetchWithSession("/api/warm", { method: "POST", signal: AbortSignal.timeout(10_000) })
    .then((res) => res.body?.cancel().catch(() => {}))
    .catch(() => {});
}

/** Forgets that the model was asked to load. For tests. */
export function resetLanguageModelWarm(): void {
  asked = false;
}

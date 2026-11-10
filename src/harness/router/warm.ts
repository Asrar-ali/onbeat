import { LOCAL_KEEP_ALIVE, ollamaUrl, providerConfigs } from "@/lib/server/providers";

/** The local model is asked to load at most this often; its keep_alive holds it in memory between. */
export const WARM_INTERVAL_MS = 5 * 60_000;

/** A load from disk can take a minute on a slow machine; the request is only kept this long. */
const WARM_TIMEOUT_MS = 120_000;

let lastWarm = 0;

/** Forgets when the model was last warmed. For tests. */
export function resetWarmState(): void {
  lastWarm = 0;
}

/**
 * Asks the local Ollama server to load the model now (an empty prompt, with keep_alive), so the
 * first reply does not wait for it. Returns at once without waiting for the load. Does nothing when
 * there is no local server, or when it was asked less than five minutes ago. Sends no text.
 * Returns true when a request was started.
 */
export function warmLocalModel(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch, now: () => number = Date.now): boolean {
  const local = providerConfigs(env).local;
  const url = ollamaUrl(env.LOCAL_LLM_URL?.trim().replace(/\/+$/, ""), "generate");
  if (!local.apiKey || !url) return false;
  const t = now();
  if (lastWarm && t - lastWarm < WARM_INTERVAL_MS) return false;
  lastWarm = t;
  fetchImpl(url, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${local.apiKey}` },
    body: JSON.stringify({ model: local.model, prompt: "", keep_alive: env.LOCAL_LLM_KEEP_ALIVE?.trim() || LOCAL_KEEP_ALIVE, stream: false }),
    signal: AbortSignal.timeout(WARM_TIMEOUT_MS),
  })
    .then((res) => {
      // The server is there but refused (a different kind of server, say): asking again in a minute is fine.
      if (!res.ok) lastWarm = 0;
      return res.body?.cancel().catch(() => {});
    })
    .catch(() => {
      // Not running yet: the next visit may find it.
      lastWarm = 0;
    });
  return true;
}

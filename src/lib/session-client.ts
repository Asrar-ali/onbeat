/**
 * Every call to OnBeat's own /api goes through here. The session cookie is handed out when a page
 * is loaded, so a tab left open past its expiry (or one opened before cookies were allowed) gets
 * 401 {"error":"session"} from every route until the page is reloaded. This helper recovers
 * without a reload: it loads "/" once (the server sets a fresh cookie on a page visit) and sends
 * the request again, once. Requests that fail at the same moment share one visit to "/".
 */

/** After a re-mint, another is not tried for this long: if it didn't help, asking again won't either. */
const COOLDOWN_MS = 60_000;

let minting: Promise<boolean> | null = null;
/** When the last re-mint finished (0: never), and how many have finished. */
let mintedAt = 0;
let mints = 0;

/** Forgets what happened so far. For tests. */
export function resetSessionClient(): void {
  minting = null;
  mintedAt = 0;
  mints = 0;
}

/** True when "/" answered at all. */
async function mint(): Promise<boolean> {
  try {
    const res = await fetch("/", { headers: { accept: "text/html" }, credentials: "same-origin", cache: "no-store" });
    // Only the Set-Cookie header is wanted, not the page.
    await res.body?.cancel().catch(() => {});
    return true;
  } catch {
    // Offline or blocked: there is nothing to retry for.
    return false;
  }
}

/** True when the cookie is worth another try: a visit to "/" has just been made or was made since the request began. */
async function renewed(mintsBefore: number): Promise<boolean> {
  if (minting) return minting;
  // Sent before the last re-mint finished, so it carried the old cookie: just send it again.
  if (mints > mintsBefore) return true;
  // Re-minted a moment ago and still refused: nothing more to do from here.
  if (mintedAt > 0 && Date.now() - mintedAt < COOLDOWN_MS) return false;
  minting = mint().finally(() => {
    mintedAt = Date.now();
    mints++;
    minting = null;
  });
  return minting;
}

async function isSessionError(res: Response): Promise<boolean> {
  if (res.status !== 401) return false;
  try {
    const body = (await res.clone().json()) as { error?: unknown } | null;
    return body?.error === "session";
  } catch {
    return false;
  }
}

/**
 * `fetch` that recovers from a missing or expired session (see above). A second 401 is returned as it
 * is. `fetchImpl` is for tests and for callers that inject one; the visit to "/" always uses the page's own.
 * A request body must be one that can be sent twice (a string, FormData or a Blob).
 */
export async function fetchWithSession(
  input: RequestInfo | URL,
  init?: RequestInit,
  fetchImpl: typeof fetch = (...a) => fetch(...a),
): Promise<Response> {
  const mintsBefore = mints;
  const first = await fetchImpl(input, init);
  if (!(await isSessionError(first))) return first;
  if (init?.signal?.aborted || !(await renewed(mintsBefore))) return first;
  return fetchImpl(input, init);
}

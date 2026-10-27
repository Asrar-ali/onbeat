export interface KeepWarmOptions {
  /** Wakes the voice server; true once it answers. */
  ping: () => Promise<boolean>;
  doc?: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
  intervalMs?: number;
  retryMs?: number;
}

/** The voice server stops a machine 300 s after its last line; this is a minute inside that. */
const INTERVAL_MS = 240_000;
const RETRY_MS = 5_000;

/**
 * Keeps the voice server awake while someone is looking at the page: a wake call every 240 s, so
 * a slow turn of conversation doesn't end in a cold start. Nothing is sent while the page is
 * hidden; coming back after 240 s or more pings at once, sooner waits out the rest. A failed ping is
 * tried once more after 5 s. Returns a function that stops it.
 */
export function startKeepWarm({ ping, doc = document, intervalMs = INTERVAL_MS, retryMs = RETRY_MS }: KeepWarmOptions): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  // The voice server was woken when the app opened, so the first ping is due one interval from now.
  let last = Date.now();
  let busy = false;
  let stopped = false;

  const visible = () => doc.visibilityState === "visible";
  const disarm = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  const arm = (ms: number, retry: boolean) => {
    disarm();
    timer = setTimeout(() => void tick(retry), ms);
  };
  async function tick(retry: boolean): Promise<void> {
    timer = null;
    if (busy || stopped) return;
    busy = true;
    last = Date.now();
    const ok = await ping().catch(() => false);
    busy = false;
    // Hidden while it was out: coming back to the page starts the timer again.
    if (stopped || !visible()) return;
    if (!ok && !retry) arm(retryMs, true);
    else arm(intervalMs, false);
  }
  const onVisibility = () => {
    if (!visible()) return disarm();
    // A ping still out arms the timer itself when it ends.
    if (busy) return;
    const due = last + intervalMs - Date.now();
    if (due <= 0) void tick(false);
    else arm(due, false);
  };

  doc.addEventListener("visibilitychange", onVisibility);
  if (visible()) arm(intervalMs, false);
  return () => {
    stopped = true;
    disarm();
    doc.removeEventListener("visibilitychange", onVisibility);
  };
}

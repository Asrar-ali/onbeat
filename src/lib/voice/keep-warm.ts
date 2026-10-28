export interface KeepWarmOptions {
  /** Wakes the voice server; true once it answers. */
  ping: () => Promise<boolean>;
  doc?: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
  intervalMs?: number;
  retryMs?: number;
  /** Pings go on for this long after the last activity (default 10 minutes). */
  idleMs?: number;
  /** True while something that counts as activity is going on (hearing is on), checked at each ping. */
  active?: () => boolean;
}

export interface KeepWarm {
  /** Stops it for good. */
  stop: () => void;
  /** Something happened (a line spoken, typing): keep going, or start again at once if it had stopped for being idle. */
  touch: () => void;
}

/** The voice server stops a machine 300 s after its last line; this is a minute inside that. */
const INTERVAL_MS = 240_000;
const RETRY_MS = 5_000;
/** A ping costs a voice-server wake-up, so they stop when nobody has done anything for this long. */
const IDLE_MS = 600_000;

/**
 * Keeps the voice server awake while someone is looking at the page and doing something: a wake call
 * every 240 s, so a slow turn of conversation doesn't end in a cold start. Nothing is sent while the
 * page is hidden; coming back after 240 s or more pings at once, sooner waits out the rest. A failed
 * ping is tried once more after 5 s. After 10 minutes with no activity (a line spoken, typing, hearing
 * on; opening the app counts) it stops, and `touch` on the next activity pings at once and starts again.
 */
export function startKeepWarm({
  ping,
  doc = document,
  intervalMs = INTERVAL_MS,
  retryMs = RETRY_MS,
  idleMs = IDLE_MS,
  active,
}: KeepWarmOptions): KeepWarm {
  let timer: ReturnType<typeof setTimeout> | null = null;
  // The voice server was woken when the app opened, so the first ping is due one interval from now.
  let last = Date.now();
  let busy = false;
  let stopped = false;
  let lastActivity = Date.now();
  /** Stopped for want of activity (as opposed to hidden, or between pings). */
  let idle = false;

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
    if (active?.()) lastActivity = Date.now();
    if (Date.now() - lastActivity >= idleMs) {
      idle = true;
      return;
    }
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
    if (idle) return;
    // A ping still out arms the timer itself when it ends.
    if (busy) return;
    const due = last + intervalMs - Date.now();
    if (due <= 0) void tick(false);
    else arm(due, false);
  };

  const touch = () => {
    lastActivity = Date.now();
    if (!idle) return;
    idle = false;
    if (visible() && !busy && !stopped) void tick(false);
  };

  doc.addEventListener("visibilitychange", onVisibility);
  if (visible()) arm(intervalMs, false);
  return {
    touch,
    stop: () => {
      stopped = true;
      disarm();
      doc.removeEventListener("visibilitychange", onVisibility);
    },
  };
}

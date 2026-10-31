/**
 * Follows a server-sent event stream with fetch, so it can send its own headers (the room's key or
 * token, never in the address) and see why a connection was refused. It mends the connection by
 * itself: a dropped or refused stream is asked for again after 1 s, then 2, 4 … up to 30 s, for as
 * long as the room has not ended, carrying on from the last event it saw (Last-Event-ID).
 */

export interface StreamEvent {
  t: string;
  text?: string;
  at?: number;
}

export interface FollowOptions {
  url: string;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
  onEvent: (event: StreamEvent) => void;
  /** The stream is open. */
  onOpen?: () => void;
  /** The stream could not be had (offline, too many requests, the server paused): it is tried again soon. `status` is 0 for no answer. */
  onDown?: (status: number) => void;
  /** The server will not serve it (no such room, a wrong key or token): it is not tried again. */
  onGone?: (status: number) => void;
  /** The room ended. */
  onEnded?: () => void;
}

export const BACKOFF_START_MS = 1000;
export const BACKOFF_CAP_MS = 30_000;
/** A stream the server closes on purpose (they are closed every 50 s) is asked for again at once. */
const REOPEN_MS = 250;

/** Statuses that mean "not now": everything else that is not 200 means "not for you". */
const RETRY = (status: number) => status === 429 || status >= 500;

/** The frames in `buffer` that are complete, and what is left over. */
function takeFrames(buffer: string): { frames: { id?: string; data: string }[]; rest: string } {
  const frames: { id?: string; data: string }[] = [];
  let rest = buffer.replace(/\r\n/g, "\n");
  let at: number;
  while ((at = rest.indexOf("\n\n")) >= 0) {
    const block = rest.slice(0, at);
    rest = rest.slice(at + 2);
    let id: string | undefined;
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("id:")) id = line.slice(3).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
    }
    if (data.length) frames.push({ id, data: data.join("\n") });
  }
  return { frames, rest };
}

/** Starts following; the returned function stops it. */
export function followStream(opts: FollowOptions): () => void {
  const fetchImpl = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const abort = new AbortController();
  let stopped = false;
  let lastId = 0;
  let delay = BACKOFF_START_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    abort.abort();
  };
  const wait = (ms: number) =>
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ms);
    });

  void (async () => {
    while (!stopped) {
      let reopenSoon = false;
      try {
        const res = await fetchImpl(opts.url, {
          headers: { accept: "text/event-stream", ...opts.headers, ...(lastId > 0 ? { "last-event-id": String(lastId) } : {}) },
          cache: "no-store",
          signal: abort.signal,
        });
        if (stopped) return;
        if (!res.ok || !res.body) {
          void res.body?.cancel().catch(() => {});
          if (!RETRY(res.status)) {
            stop();
            opts.onGone?.(res.status);
            return;
          }
          opts.onDown?.(res.status);
        } else {
          opts.onOpen?.();
          delay = BACKOFF_START_MS;
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          for (;;) {
            const { value, done } = await reader.read();
            if (done || stopped) break;
            buffer += decoder.decode(value, { stream: true });
            const { frames, rest } = takeFrames(buffer);
            buffer = rest;
            for (const frame of frames) {
              const id = Number(frame.id);
              if (Number.isSafeInteger(id) && id > lastId) lastId = id;
              let event: StreamEvent;
              try {
                event = JSON.parse(frame.data) as StreamEvent;
              } catch {
                continue;
              }
              if (typeof event.t !== "string") continue;
              opts.onEvent(event);
              if (event.t === "ended") {
                stop();
                opts.onEnded?.();
                return;
              }
            }
          }
          if (stopped) return;
          reopenSoon = true;
        }
      } catch {
        if (stopped) return;
        opts.onDown?.(0);
      }
      await wait(reopenSoon ? REOPEN_MS : delay);
      if (!reopenSoon) delay = Math.min(delay * 2, BACKOFF_CAP_MS);
    }
  })();

  return stop;
}

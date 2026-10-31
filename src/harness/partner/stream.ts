import { isEnded, type PartnerEventType, type RoomStore, type StoredEvent } from "./room";

/** The partner's phone sees what is shown to it; the person's device hears only what the partner typed. */
export type StreamSide = "partner" | "host";

const VISIBLE: Record<StreamSide, ReadonlySet<PartnerEventType>> = {
  partner: new Set(["caption", "spoken", "typing", "paused", "ended"]),
  host: new Set(["from_partner", "ended"]),
};

/** A stream is closed after this long, so a host with a time limit per request does not cut it off; the browser asks again with Last-Event-ID. */
export const STREAM_MAX_MS = 50_000;
/** A comment line is sent this often so a proxy does not close a quiet stream. */
export const STREAM_PING_MS = 15_000;

export const SSE_HEADERS = {
  "content-type": "text/event-stream; charset=utf-8",
  "cache-control": "no-store, no-transform",
  "x-accel-buffering": "no",
} as const;

interface Options {
  side: StreamSide;
  /** Send only events newer than this (the browser's Last-Event-ID). */
  after?: number;
  signal?: AbortSignal;
  maxMs?: number;
  pingMs?: number;
}

const encoder = new TextEncoder();

function frame(event: StoredEvent | { t: "ended"; at: number }): Uint8Array {
  const { t, at } = event;
  const text = "text" in event ? event.text : undefined;
  const id = "seq" in event ? `id: ${event.seq}\n` : "";
  return encoder.encode(`${id}data: ${JSON.stringify(text === undefined ? { t, at } : { t, text, at })}\n\n`);
}

/**
 * Server-sent events for one room: what the room already holds (newer than `after`), then each new
 * event as it comes, until the room ends or expires (an `ended` event is sent and the stream
 * closes), the request goes away, or `maxMs` passes. The text of events is never logged.
 */
export function eventStream(store: RoomStore, code: string, opts: Options): ReadableStream<Uint8Array> {
  const maxMs = opts.maxMs ?? STREAM_MAX_MS;
  const pingMs = opts.pingMs ?? STREAM_PING_MS;
  const stopped = new AbortController();
  opts.signal?.addEventListener("abort", () => stopped.abort(), { once: true });

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (bytes: Uint8Array) => {
        if (!stopped.signal.aborted) controller.enqueue(bytes);
      };
      const deadline = Date.now() + maxMs;
      let after = opts.after ?? 0;
      let lastSent = Date.now();
      try {
        send(encoder.encode("retry: 1000\n\n"));
        while (!stopped.signal.aborted) {
          const room = await store.get(code);
          if (!room) {
            send(frame({ t: "ended", at: store.now() }));
            break;
          }
          let ended = false;
          for (const event of await store.read(code, after)) {
            after = Math.max(after, event.seq);
            if (!VISIBLE[opts.side].has(event.t)) continue;
            send(frame(event));
            lastSent = Date.now();
            if (event.t === "ended") ended = true;
          }
          if (ended) break;
          if (isEnded(room, store.now())) {
            send(frame({ t: "ended", at: store.now() }));
            break;
          }
          if (Date.now() >= deadline) break;
          await store.wait(code, after, Math.min(pingMs, deadline - Date.now()), stopped.signal);
          if (Date.now() - lastSent >= pingMs * 0.9) {
            send(encoder.encode(": ping\n\n"));
            lastSent = Date.now();
          }
        }
      } catch {
        // The store failed or the reader went away: closing lets the browser reconnect.
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed by a cancel.
        }
      }
    },
    cancel() {
      stopped.abort();
    },
  });
}

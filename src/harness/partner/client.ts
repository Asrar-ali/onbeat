import { fetchWithSession } from "@/lib/session-client";
import { cleanText, HOST_TOKEN_HEADER, PUBLISH_TEXT_MAX, type CreatedRoom } from "./protocol";
import { followStream } from "./sse-client";

/**
 * The person's device side of the partner view: make a room, publish what is said, hear what the
 * other person types, end the room. Nothing here is stored or logged; a request that fails is
 * tried once more and then dropped.
 */

/** Captions are sent at most this often, however fast the words come. */
export const CAPTION_EVERY_MS = 250;
/** A typing signal is sent at most this often; the partner's page shows it for a few seconds. */
export const TYPING_EVERY_MS = 2500;
const RETRY_AFTER_MS = 1000;

export type HostRoom = Pick<CreatedRoom, "code" | "hostToken">;

const COULDNT_START = "Couldn't start sharing. Check your connection and try again.";

export async function createRoom(fetchImpl: typeof fetch = fetchWithSession): Promise<CreatedRoom> {
  let res: Response;
  try {
    res = await fetchImpl("/api/partner", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "create" }) });
  } catch {
    throw new Error(COULDNT_START);
  }
  if (!res.ok) throw new Error(COULDNT_START);
  return (await res.json()) as CreatedRoom;
}

export async function endRoom(room: HostRoom, fetchImpl: typeof fetch = fetchWithSession): Promise<void> {
  await fetchImpl("/api/partner", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ op: "end", code: room.code, hostToken: room.hostToken }) }).catch(() => {});
}

/** Ends the room as the page goes away; a beacon survives the page closing where a fetch may not. */
export function endRoomOnLeave(room: HostRoom): void {
  const body = new Blob([JSON.stringify({ op: "end", code: room.code, hostToken: room.hostToken })], { type: "application/json" });
  try {
    navigator.sendBeacon?.("/api/partner", body);
  } catch {
    // The room still ends by itself after two hours.
  }
}

type Item = { t: "caption" | "spoken" | "typing"; text?: string };

interface PublisherOptions {
  fetchImpl?: typeof fetch;
  /** Lines could not be sent even after trying again. */
  onError?: () => void;
  /** The server says the room has ended (or expired). */
  onEnded?: () => void;
}

/**
 * Sends captions, spoken lines and typing signals to a room. Captions are coalesced to the newest
 * and typing signals are spaced out; spoken lines are never dropped or reordered. `pause()` throws
 * away everything waiting, cancels a request in flight and ignores new events until `resume()`:
 * that is how off the record stops the relay at once.
 */
export class PartnerPublisher {
  private queue: Item[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending = false;
  private paused = false;
  private dead = false;
  private lastTyping = -Infinity;
  private abort: AbortController | null = null;
  private noticeAbort: AbortController | null = null;
  private generation = 0;
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly room: HostRoom,
    private readonly opts: PublisherOptions = {},
  ) {
    this.fetchImpl = opts.fetchImpl ?? fetchWithSession;
  }

  caption(text: string): void {
    if (!this.accepts()) return;
    // Only the newest caption is worth sending: it replaces one still waiting, in its place in the order.
    const i = this.queue.findIndex((q) => q.t === "caption");
    const item: Item = { t: "caption", text: text.slice(0, PUBLISH_TEXT_MAX) };
    if (i >= 0) this.queue[i] = item;
    else this.queue.push(item);
    this.schedule();
  }

  spoken(text: string): void {
    if (!this.accepts() || !cleanText(text, PUBLISH_TEXT_MAX)) return;
    this.queue.push({ t: "spoken", text: text.slice(0, PUBLISH_TEXT_MAX) });
    this.schedule();
  }

  typing(): void {
    if (!this.accepts()) return;
    const now = Date.now();
    if (now - this.lastTyping < TYPING_EVERY_MS) return;
    this.lastTyping = now;
    this.queue.push({ t: "typing" });
    this.schedule();
  }

  /** Stops at once: nothing waiting is sent, a request in flight is cancelled, and events are ignored until resume. */
  pause(): void {
    this.paused = true;
    this.discard();
  }

  resume(): void {
    this.paused = false;
  }

  /**
   * Tells the other person's page that sharing is paused (off the record is on) or back. It says only
   * that, no words, and is sent even while paused: it is the one thing that is. Not retried.
   */
  async sendPaused(on: boolean): Promise<void> {
    if (this.dead) return;
    this.noticeAbort?.abort();
    const abort = new AbortController();
    this.noticeAbort = abort;
    try {
      await this.fetchImpl("/api/partner", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "publish", code: this.room.code, hostToken: this.room.hostToken, events: [{ t: "paused", text: on ? "on" : "off" }] }),
        signal: abort.signal,
      });
    } catch {
      // The other person's page just doesn't say so; nothing else was shared.
    }
  }

  /** The end: like pause, for good. */
  close(): void {
    this.dead = true;
    this.noticeAbort?.abort();
    this.discard();
  }

  private accepts(): boolean {
    return !this.paused && !this.dead;
  }

  private discard(): void {
    this.generation++;
    this.queue = [];
    clearTimeout(this.timer);
    this.timer = undefined;
    this.abort?.abort();
    this.abort = null;
    this.sending = false;
  }

  private schedule(): void {
    if (this.timer !== undefined || this.sending) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, CAPTION_EVERY_MS);
  }

  private async flush(): Promise<void> {
    if (this.sending || !this.accepts() || this.queue.length === 0) return;
    const batch = this.queue.splice(0, 10);
    const generation = this.generation;
    this.sending = true;
    for (let attempt = 0; attempt < 2; attempt++) {
      const abort = new AbortController();
      this.abort = abort;
      try {
        const res = await this.fetchImpl("/api/partner", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ op: "publish", code: this.room.code, hostToken: this.room.hostToken, events: batch }),
          signal: abort.signal,
        });
        if (generation !== this.generation) return;
        if (res.status === 410 || res.status === 404) {
          this.close();
          this.opts.onEnded?.();
          return;
        }
        if (res.ok) break;
      } catch {
        if (generation !== this.generation) return;
      }
      if (attempt === 1) {
        this.opts.onError?.();
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
      if (generation !== this.generation) return;
    }
    if (generation !== this.generation) return;
    this.sending = false;
    this.abort = null;
    if (this.queue.length) this.schedule();
  }
}

interface ListenOptions {
  /** A line the other person typed. */
  onLine: (text: string) => void;
  /** The room ended, expired or is gone. */
  onEnded: () => void;
  fetchImpl?: typeof fetch;
}

/**
 * Listens for what the other person types, with the host token in a header (not in the address).
 * It mends its own connection. Returns a function that stops listening.
 */
export function listenFromPartner(room: HostRoom, opts: ListenOptions): () => void {
  return followStream({
    url: `/api/partner?code=${room.code}`,
    headers: { [HOST_TOKEN_HEADER]: room.hostToken },
    fetchImpl: opts.fetchImpl ?? fetchWithSession,
    onEvent: (event) => {
      if (event.t === "from_partner" && typeof event.text === "string" && event.text) opts.onLine(event.text);
    },
    onEnded: opts.onEnded,
    // No such room, or not ours: nothing more will come.
    onGone: opts.onEnded,
  });
}

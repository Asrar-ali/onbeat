import type { WorkerLike } from "@/lib/worker-like";
import { backupVoice, type EngineChoice } from "./choices";
import type { VoiceSource, VoiceWorkerMessage, VoiceWorkerRequest } from "./messages";
import { decodeWav, type Pcm } from "./wav";

/**
 * An HTTP error from /api/speak. 4xx answers are about the request, not an outage. `reason` is the
 * `error` the route answered with ("paused", "unconfigured", "daily_cap", ...), when it said.
 */
export class SpeakError extends Error {
  constructor(
    readonly status: number,
    readonly reason?: string,
  ) {
    super(`speak failed with ${status}`);
  }
}

/** A 503 that says the voice is switched off or not set up: a decision, not a failure to recover from. */
const REFUSING_REASONS = new Set(["paused", "unconfigured"]);

/**
 * True for a refusal, not an outage: a 4xx answer (a bad line, no session, rate limited), or a 503
 * that says the voice server is paused or not set up. Neither is worth downloading the backup voice.
 */
export function aboutTheRequest(err: unknown): boolean {
  if (!(err instanceof SpeakError)) return false;
  return (err.status >= 400 && err.status < 500) || (err.status === 503 && err.reason !== undefined && REFUSING_REASONS.has(err.reason));
}

/** A voice the route speaks from ElevenLabs ("eleven:<id>"). */
function isElevenLabs(voice: string): boolean {
  return voice.startsWith("eleven:");
}

/** The most the voice server takes in one request. A longer line is made in parts and joined. */
export const MAX_LINE = 300;

/** Splits a line into parts of at most `max` characters: at sentence ends where it can, then after commas, then at spaces. */
export function splitLine(text: string, max: number): string[] {
  const pieces = (t: string, seps: RegExp[]): string[] => {
    if (t.length <= max) return [t];
    const [sep, ...rest] = seps;
    // A single word longer than a part: cut it rather than go over.
    if (!sep) return t.match(new RegExp(`[^]{1,${max}}`, "g")) ?? [];
    return t.split(sep).flatMap((piece) => pieces(piece, rest));
  };
  const parts: string[] = [];
  for (const piece of pieces(text.trim(), [/(?<=[.!?])\s+/, /(?<=[,;:])\s+/, /\s+/])) {
    const last = parts.at(-1);
    if (last !== undefined && last.length + 1 + piece.length <= max) parts[parts.length - 1] = `${last} ${piece}`;
    else parts.push(piece);
  }
  return parts;
}

export interface RouterDeps {
  kokoro: WorkerLike | null;
  /**
   * Resolves with the clip: samples already decoded (Ogg Opus or MP3 from the voice server), or
   * WAV bytes to read here. Rejects with SpeakError(status) for an HTTP error, anything else for a
   * network failure, an undecodable clip or an abort.
   */
  speak: (req: { text: string; voice: string; speed: number }, signal: AbortSignal) => Promise<ArrayBuffer | Pcm>;
  /**
   * True when the voice server answered that it's ready, false when it is down. Rejects with a
   * SpeakError when it refused the call (4xx: no session, rate limited; 503 paused or unconfigured): that is not an outage.
   */
  warm: () => Promise<boolean>;
  /** The OnBeat voice id of the open profile: what the backup voice should match when an ElevenLabs line has to fall back. */
  fallbackVoice?: () => string;
  /** False when Kokoro's ~90 MB download is unwelcome (the data saver is on). Asked each time it would start. Default: allowed. */
  canDownload?: () => boolean;
  lineWaitMs?: number;
  preparedWaitMs?: number;
  idleMs?: number;
  retryMs?: number;
}

type Generate = Extract<VoiceWorkerRequest, { type: "generate" }>;
/** `parts`: how many requests the line takes; each gets the full wait. */
type InFlight = { job: Generate; parts: number; ctrl: AbortController; deadline: number; timer: ReturnType<typeof setTimeout> };

/**
 * Sits where the Kokoro worker used to: lines go to Chatterbox through /api/speak. Kokoro, the
 * backup, is not downloaded until Chatterbox has let the app down once: the wake call at start is refused (a 4xx, or a 503 that says
 * the voice is paused or not set up) or fails, or a line fails with a 5xx, a network error or a timeout (a line refused with a 4xx does not count). Never with the data saver on. From then on
 * it makes lines in each voice's Kokoro partner while Chatterbox is down.
 * A line that Chatterbox can't make while Kokoro isn't ready is answered with an error at once,
 * so the engine's device voice says it.
 */
export class VoiceRouter implements WorkerLike {
  onmessage: ((event: MessageEvent) => void) | null = null;
  /** null until the first wake call, so that call's "waking" reaches the engine. Treated like "waking". */
  private source: VoiceSource | null = null;
  private kokoroReady = false;
  private kokoroFailed: boolean;
  /** Kokoro has been asked to download. */
  private kokoroRequested = false;
  /** Chatterbox has had a real outage (not a refusal) in this session: the backup is worth its download. */
  private outageSeen = false;
  /** The voice server did not answer the wake call (refused or failed): the backup is the voice the first line will need, so it loads now, not at that line. */
  private backupWanted = false;
  private stopped = false;
  /** Where lines are made. "device" never reaches the router (the engine speaks those itself). */
  private pick: EngineChoice = "server";
  private readySent = false;
  private failures = 0;
  private lastLineAt = 0;
  /** Lines waiting for Chatterbox to wake. */
  private held: Generate[] = [];
  /**
   * The voice server and Kokoro both make lines in the order they arrive, so the router keeps
   * the lines back itself: one prepared line at a time with Chatterbox (a line being said goes
   * at once, behind that one at most), and one line at a time with Kokoro, the line being said first.
   */
  private queued: Generate[] = [];
  /** The line sent to Chatterbox as prepared and not answered yet. */
  private preparedId: number | null = null;
  private kokoroQueue: Generate[] = [];
  /** The line Kokoro is making. */
  private kokoroBusy: Generate | null = null;
  /** Lines sent to Chatterbox and not answered yet, with when each gives up. */
  private inFlight = new Map<number, InFlight>();
  private waking: Promise<void> | null = null;
  /** Lines Kokoro is making only the rest of, after Chatterbox sent their first parts: which parts the clip covers. */
  private rests = new Map<number, { from: number; to: number; of: number }>();
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly deps: RouterDeps) {
    this.kokoroFailed = !deps.kokoro;
    if (deps.kokoro) {
      deps.kokoro.onmessage = (e: MessageEvent) => this.fromKokoro(e.data as VoiceWorkerMessage);
      // The worker's script failed to load, or it died: the same as it saying so.
      deps.kokoro.onerror = (e: ErrorEvent) => this.fromKokoro({ type: "error", message: e.message || "The backup voice stopped" });
    }
  }

  postMessage(message: unknown): void {
    const msg = message as VoiceWorkerRequest;
    if (msg.type === "engine") return this.useEngine(msg.engine);
    if (msg.type === "load") {
      // Only the voice server wakes up now. Kokoro waits until Chatterbox has let a line down, or until the person picks it.
      if (this.pick === "server") void this.wake();
      return;
    }
    if (msg.type === "urgent") return this.nowUrgent(msg.id);
    this.route(msg);
  }

  terminate(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    for (const f of this.inFlight.values()) {
      clearTimeout(f.timer);
      f.ctrl.abort();
    }
    this.held = [];
    this.queued = [];
    this.kokoroQueue = [];
    this.deps.kokoro?.terminate();
  }

  /**
   * The person's choice of engine. "on-device-ai": Kokoro downloads now (the person asked for it, so
   * the data saver doesn't stop it) and makes every line; the voice server is left alone. "server":
   * as always, and the engine is told the state again. "device": nothing here is used.
   */
  private useEngine(engine: EngineChoice): void {
    if (this.pick === engine) return;
    this.pick = engine;
    // Lines waiting for the voice server belong to the engine that was chosen when they were asked for.
    this.held = [];
    this.queued = [];
    this.kokoroQueue = [];
    this.readySent = false;
    if (engine === "on-device-ai") {
      // Nothing is waking: the status line has nothing to say, and the picker shows the download's progress.
      this.post({ type: "source", source: "awake" });
      this.loadKokoro();
      if (!this.deps.kokoro || this.kokoroFailed) this.noVoiceLeft();
      else if (this.kokoroReady) this.sendReady();
    } else if (engine === "server") {
      if (this.source === null) return void this.wake();
      this.post({ type: "source", source: this.source });
      if (this.source === "awake" || (this.source === "down" && this.kokoroReady)) this.sendReady();
      else if (this.source === "down") this.noVoiceLeft();
      // Down while another engine was chosen: the retries paused, so try now.
      if (this.source === "down") void this.wake();
    }
  }

  /** The voice server answered a keep-warm ping: it is awake, so the next line needn't wake it again. */
  warmed(): void {
    if (this.source === "awake") this.lastLineAt = Date.now();
  }

  /**
   * A line sent earlier as prepared is now being said. Held: handle it as urgent now. Waiting its
   * turn for Chatterbox: it goes at once. Waiting for Kokoro: it goes next. With Chatterbox: it
   * gets the urgent wait from now (never longer than it had), then goes to Kokoro. Lines Kokoro is
   * making, answered or unknown need nothing.
   */
  private nowUrgent(id: number): void {
    const at = this.held.findIndex((j) => j.id === id);
    if (at >= 0) {
      const job = { ...this.held[at], urgent: true };
      if (this.kokoroReady && !this.kokoroFailed) {
        this.held.splice(at, 1);
        this.viaKokoro(job);
      } else this.held[at] = job;
      return;
    }
    const waiting = this.queued.findIndex((j) => j.id === id);
    if (waiting >= 0) {
      const [job] = this.queued.splice(waiting, 1);
      return void this.viaChatterbox({ ...job, urgent: true });
    }
    const backup = this.kokoroQueue.findIndex((j) => j.id === id);
    if (backup >= 0) {
      const [job] = this.kokoroQueue.splice(backup, 1);
      return this.viaKokoro({ ...job, urgent: true });
    }
    const f = this.inFlight.get(id);
    if (!f || f.job.urgent) return;
    f.job = { ...f.job, urgent: true };
    const deadline = Math.min(f.deadline, Date.now() + (this.deps.lineWaitMs ?? 6000) * f.parts);
    if (deadline === f.deadline) return;
    clearTimeout(f.timer);
    f.deadline = deadline;
    f.timer = setTimeout(() => f.ctrl.abort(), deadline - Date.now());
  }

  private post(message: VoiceWorkerMessage): void {
    this.onmessage?.({ data: message } as MessageEvent);
  }

  private setSource(source: VoiceSource): void {
    if (this.source === source) return;
    this.source = source;
    this.post({ type: "source", source });
  }

  private sendReady(): void {
    if (this.readySent) return;
    this.readySent = true;
    this.post({ type: "ready" });
  }

  private wake(): Promise<void> {
    this.waking ??= (async () => {
      // A retry while down stays down (lines keep going to Kokoro) until it succeeds.
      if (this.source !== "down") {
        this.setSource("waking");
        // Prepared lines waiting their turn wait for the wake now, like new ones.
        this.held.unshift(...this.queued);
        this.queued = [];
      }
      // A refusal (a 4xx) takes the voice down for the minute like a failure does, but is no outage.
      let outage = true;
      const ok = await this.deps.warm().catch((err: unknown) => {
        outage = !aboutTheRequest(err);
        return false;
      });
      this.waking = null;
      // The person picked another voice while the server was being asked: its answer is no longer wanted,
      // and must not start a download. Picking the server again wakes it afresh.
      if (this.pick !== "server") {
        this.source = null;
        return;
      }
      if (ok) this.setAwake();
      else this.setDown(outage);
    })();
    return this.waking;
  }

  private setAwake(): void {
    this.failures = 0;
    this.lastLineAt = Date.now();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.sendReady();
    this.setSource("awake");
    const held = this.held;
    this.held = [];
    for (const job of held) this.toChatterbox(job);
  }

  /** `outage`: false when the voice server refused the call rather than being unreachable or failing. */
  private setDown(outage = true): void {
    if (outage) this.noteOutage();
    // Down for any reason, a refusal included (not set up, paused): the first line is about to need the backup voice, and its ~90 MB
    // model takes seconds to load. Start now, while nothing is waiting for it. The data saver still stops it (loadKokoro asks).
    if (this.pick === "server") {
      this.backupWanted = true;
      this.loadKokoro();
    }
    this.setSource("down");
    const waiting = [...this.queued, ...this.held];
    this.queued = [];
    this.held = [];
    for (const job of waiting) this.viaKokoro(job);
    if (!this.retryTimer)
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        if (this.pick === "server") void this.wake();
      }, this.deps.retryMs ?? 60_000);
    this.noVoiceLeft();
  }

  /** Chatterbox really failed (a 5xx, a network error or a timeout): from now on the backup is worth its download. */
  private noteOutage(): void {
    // Only the voice server's failures count, and only while it is the voice in use.
    if (this.pick !== "server") return;
    this.outageSeen = true;
    this.loadKokoro();
  }

  /** Starts Kokoro's download, once. It is only worth ~90 MB once the voice server has failed or refused the wake call (or a line failed), and not on a data saver; unless the person picked it. */
  private loadKokoro(): void {
    const chosen = this.pick === "on-device-ai";
    // The device voice downloads nothing, whatever the voice server did.
    if (this.pick === "device") return;
    if (this.stopped || !(this.outageSeen || this.backupWanted || chosen) || this.kokoroRequested || !this.deps.kokoro || this.kokoroFailed) return;
    if (!chosen && this.deps.canDownload && !this.deps.canDownload()) return;
    this.kokoroRequested = true;
    try {
      this.deps.kokoro.postMessage({ type: "load" });
    } catch (err) {
      // The worker couldn't be made or started: the backup is not coming, and the device voice speaks.
      console.error("VoiceRouter: couldn't start the backup voice", err);
      this.kokoroFailed = true;
      this.noVoiceLeft();
    }
  }

  /** Kokoro can't be had (failed, absent, or not allowed to download) and Chatterbox is down: the engine falls back to the device voice. */
  private noVoiceLeft(): void {
    if (this.pick !== "on-device-ai" && this.source !== "down") return;
    if (this.deps.kokoro && !this.kokoroFailed && this.kokoroRequested) return;
    this.readySent = false;
    this.post({ type: "error", message: "No natural voice is available" });
  }

  private route(job: Generate): void {
    if (this.pick === "on-device-ai") return this.viaKokoro(job);
    // The engine speaks "device" lines itself, so none arrive.
    if (this.pick === "device") {
      this.post({ type: "error", id: job.id, message: "The device voice was chosen" });
      return;
    }
    // An ElevenLabs voice doesn't depend on the OnBeat voice server's health: the route speaks it from ElevenLabs, or falls back
    // to the person's OnBeat voice itself. Only if the route fails does the line go to the backup voice.
    if (isElevenLabs(job.voice)) return void this.viaChatterbox(job);
    if (this.source === "awake" && Date.now() - this.lastLineAt > (this.deps.idleMs ?? 300_000)) void this.wake();
    if (this.source === "awake") return this.toChatterbox(job);
    if (this.source === "down") return this.viaKokoro(job);
    if (job.urgent && this.kokoroReady && !this.kokoroFailed) return this.viaKokoro(job);
    this.held.push(job);
  }

  /** A line being said goes at once; a prepared one waits its turn. */
  private toChatterbox(job: Generate): void {
    if (job.urgent) return void this.viaChatterbox(job);
    this.queued.push(job);
    this.nextPrepared();
  }

  /** Sends the next prepared line when Chatterbox is awake and has none. */
  private nextPrepared(): void {
    if (this.source !== "awake" || this.preparedId !== null) return;
    const job = this.queued.shift();
    if (!job) return;
    this.preparedId = job.id;
    void this.viaChatterbox(job);
  }

  private async viaChatterbox(job: Generate): Promise<void> {
    const ctrl = new AbortController();
    const parts = splitLine(job.text, MAX_LINE);
    const wait = (job.urgent ? (this.deps.lineWaitMs ?? 6000) : (this.deps.preparedWaitMs ?? 25_000)) * parts.length;
    const f: InFlight = { job, parts: parts.length, ctrl, deadline: Date.now() + wait, timer: setTimeout(() => ctrl.abort(), wait) };
    this.inFlight.set(job.id, f);
    // How many parts have been sent.
    let sent = 0;
    try {
      // One part after another: asking for the next at once could start a second, cold, server.
      for (const text of parts) {
        const clip = await this.deps.speak({ text, voice: job.voice, speed: job.speed }, ctrl.signal);
        const { samples, sampleRate } = "samples" in clip ? clip : decodeWav(clip);
        this.failures = 0;
        this.lastLineAt = Date.now();
        // Each part goes as soon as it is made, so a long line starts playing while the rest is made.
        const part = parts.length > 1 ? { part: { from: sent, to: sent + 1, of: parts.length } } : {};
        this.post({ type: "audio", id: job.id, samples, sampleRate, ...part });
        sent++;
      }
    } catch (err) {
      const eleven = isElevenLabs(job.voice);
      const refused = eleven || aboutTheRequest(err);
      // The day's allowance is used up: say so before the line falls back, so the screen can explain it.
      if (err instanceof SpeakError && err.reason === "daily_cap") this.post({ type: "capped" });
      const down = !refused && ++this.failures >= 2;
      // The first real outage starts the backup downloading; this line is said by the device voice.
      // A refusal (a 4xx) is about the request, so the line falls back without the download.
      // A failed ElevenLabs line says nothing about the OnBeat voice server.
      if (!refused) this.noteOutage();
      // f.job, not job: the line may have become urgent while it was in flight. It goes to Kokoro
      // before the prepared lines that were waiting behind it. Parts already sent may be playing:
      // Kokoro makes only the rest.
      if (sent === 0) this.viaKokoro(f.job);
      else this.viaKokoro({ ...f.job, text: parts.slice(sent).join(" ") }, { from: sent, to: parts.length, of: parts.length });
      if (down && this.pick === "server") this.setDown();
    } finally {
      clearTimeout(f.timer);
      this.inFlight.delete(job.id);
      if (this.preparedId === job.id) this.preparedId = null;
      this.nextPrepared();
    }
  }

  /** Kokoro makes one line at a time; the line being said goes first. `rest`: the job is the rest of a line, covering these parts. */
  private viaKokoro(job: Generate, rest?: { from: number; to: number; of: number }): void {
    if (!this.deps.kokoro || this.kokoroFailed) {
      this.post({ type: "error", id: job.id, message: "No backup voice" });
      return;
    }
    // Still downloading, or not allowed to: the line is not queued behind a download that can take
    // minutes. The engine's device voice says it now.
    if (!this.kokoroReady) {
      this.loadKokoro();
      this.post({ type: "error", id: job.id, message: "The backup voice isn't ready" });
      return;
    }
    if (rest) this.rests.set(job.id, rest);
    if (job.urgent) this.kokoroQueue.unshift(job);
    else this.kokoroQueue.push(job);
    this.nextKokoro();
  }

  private nextKokoro(): void {
    if (this.kokoroBusy || !this.deps.kokoro || this.kokoroFailed) return;
    const job = this.kokoroQueue.shift();
    if (!job) return;
    this.kokoroBusy = job;
    this.deps.kokoro.postMessage({ type: "generate", id: job.id, text: job.text, voice: backupVoice(isElevenLabs(job.voice) ? (this.deps.fallbackVoice?.() ?? job.voice) : job.voice), speed: job.speed, urgent: job.urgent });
  }

  private fromKokoro(msg: VoiceWorkerMessage): void {
    switch (msg.type) {
      case "ready": {
        this.kokoroReady = true;
        this.sendReady();
        // Lines being said were held only because there was no backup yet.
        const now = this.held.filter((j) => j.urgent);
        this.held = this.held.filter((j) => !j.urgent);
        for (const job of now) this.viaKokoro(job);
        return;
      }
      case "progress":
        this.post(msg);
        return;
      case "audio":
        // Only the line Kokoro was given: nothing is answered twice.
        if (msg.id !== this.kokoroBusy?.id) return;
        this.kokoroBusy = null;
        const part = this.rests.get(msg.id);
        this.rests.delete(msg.id);
        // The backup voice is only "the backup" when the voice server was the choice.
        this.post({ ...msg, ...(this.pick === "server" ? { backup: true } : {}), ...(part ? { part } : {}) });
        this.nextKokoro();
        return;
      case "error":
        if (msg.id === undefined) {
          this.kokoroFailed = true;
          if (this.pick === "on-device-ai") this.readySent = false;
          const lost = [...(this.kokoroBusy ? [this.kokoroBusy] : []), ...this.kokoroQueue];
          this.kokoroBusy = null;
          this.kokoroQueue = [];
          for (const job of lost) {
            this.rests.delete(job.id);
            this.post({ type: "error", id: job.id, message: msg.message });
          }
          this.noVoiceLeft();
        } else if (msg.id === this.kokoroBusy?.id) {
          this.kokoroBusy = null;
          this.rests.delete(msg.id);
          this.post(msg);
          this.nextKokoro();
        }
        return;
      case "source":
        return;
    }
  }
}

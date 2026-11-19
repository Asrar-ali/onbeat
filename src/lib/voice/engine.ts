import { trace } from "@/lib/perf/trace";
import type { WorkerLike } from "@/lib/worker-like";
import type { EngineChoice } from "./choices";
import type { VoiceSource, VoiceWorkerMessage } from "./messages";
import { MAX_LINE, splitLine } from "./router";

export type VoiceMode = "loading" | "natural" | "basic";

export interface AudioOut {
  /** Resolves when playback finishes or is stopped. */
  play(samples: Float32Array, sampleRate: number): Promise<void>;
  stop(): void;
}

export interface BasicSpeech {
  /** Resolves when speech finishes, errors or is cancelled. */
  speak(text: string, rate: number): Promise<void>;
  stop(): void;
}

/** One line spoken in a different voice and speed, leaving the current voice alone. */
export type VoiceOverride = { voice: string; speed: number };
type Clip = { samples: Float32Array; sampleRate: number; backup?: boolean };
/**
 * A line's clips, in order. A long line's arrive a piece at a time, so it can start before the rest
 * is made: `parts` grows as they come, `covered` counts the line's parts they cover, and `value` is
 * set once the line is complete. `changed` is told when a piece arrives or the line fails.
 */
type Entry = { id: number; promise: Promise<Clip[]>; value?: Clip[]; parts: Clip[]; covered: number; failed: boolean; changed: Set<() => void> };
type Job = { id: number; key: string; text: string; voice: string; speed: number; urgent: boolean };
/**
 * start/end are replies (what the user said); sampleStart/sampleEnd are voice samples.
 * waiting is on while a reply waits for its clip in the chosen voice; fallback names a reply
 * the device voice said because that clip failed or took too long.
 * backup names a reply said by the backup voice because Chatterbox couldn't make it in time.
 */
type Events = {
  start: string;
  /** Sound is about to come out: the first clip plays or the device voice begins. A reply only, once for a line. */
  audioStart: string;
  end: string;
  sampleStart: string;
  sampleEnd: string;
  mode: VoiceMode;
  progress: number;
  waiting: boolean;
  fallback: string;
  source: VoiceSource;
  backup: string;
};

/**
 * Once the natural voice is ready, a reply waits this long for its clip before the device's voice
 * says it instead. Someone who types to talk can't wait longer in silence: a clip from the voice
 * server takes 1 to 2 s, so more than 2 s means it is cold or down. The clip is still made and
 * cached, so the same line is in the chosen voice next time.
 */
const REPLY_WAIT_MS = 2_000;
/** A sample is not in a hurry: it waits for that voice rather than playing the device's, which would be a different voice. */
const SAMPLE_WAIT_MS = 20_000;
/** Clips kept, by voice + speed + text. The one used longest ago goes first. A short line is a few hundred KB of samples. */
const CLIP_CACHE_SIZE = 50;

export interface VoiceEngineDeps {
  worker: WorkerLike | null;
  audio: AudioOut;
  basic: BasicSpeech;
  voice: () => string;
  speed: () => number;
  /** How long a reply waits for its clip. A function is asked each time (an ElevenLabs line gets a little longer than the voice server's). */
  naturalWaitMs?: number | (() => number);
  /** False when a reply's clip must not be made before it is asked for (the data saver is on). Hovering or focusing a card still prepares it. Default: allowed. */
  autoPrepare?: () => boolean;
  cacheSize?: number;
  /** Lines in progress at once. The Kokoro worker makes one at a time; the router can do more. */
  parallel?: number;
}

export class VoiceEngine {
  mode: VoiceMode = "loading";
  source: VoiceSource = "waking";
  /** The voice server turned a line away because the day's allowance is used up; true until a line is made in the chosen voice again. */
  capped = false;
  private lastReplies: string[] = [];
  private listeners: { [K in keyof Events]: Set<(v: Events[K]) => void> } = {
    start: new Set(),
    audioStart: new Set(),
    end: new Set(),
    sampleStart: new Set(),
    sampleEnd: new Set(),
    mode: new Set(),
    progress: new Set(),
    waiting: new Set(),
    fallback: new Set(),
    source: new Set(),
    backup: new Set(),
  };
  private clips = new Map<string, Entry>();
  private pending = new Map<number, { entry: Entry; resolve: (c: Clip[]) => void; reject: (e: Error) => void }>();
  /** Clips not yet sent to the worker. It has limited room, so what is said next goes first. */
  private queue: Job[] = [];
  /** The clips the worker is making now, by id. */
  private busy = new Map<number, Job>();
  private nextId = 1;
  private token = 0;
  private playing: { text: string; sample: boolean } | null = null;
  private waitingNow = false;
  /** Where lines are made, by the person's choice. */
  private choice: EngineChoice = "server";
  /** The engine the worker was last told. */
  private told: EngineChoice = "server";

  constructor(private readonly deps: VoiceEngineDeps) {
    if (deps.worker) deps.worker.onmessage = (e: MessageEvent) => this.onWorkerMessage(e.data as VoiceWorkerMessage);
  }

  /** The reply being spoken; a sample is not one. */
  get current(): string | null {
    return this.playing && !this.playing.sample ? this.playing.text : null;
  }

  on<K extends keyof Events>(event: K, cb: (v: Events[K]) => void): () => void {
    this.listeners[event].add(cb);
    return () => this.listeners[event].delete(cb);
  }

  load(): void {
    if (!this.deps.worker) {
      this.setMode("basic");
      return;
    }
    // Tell the router first, so a device voice never wakes the voice server.
    if (this.choice !== this.told) this.tell();
    if (this.choice === "device") this.setMode("basic");
    this.deps.worker.postMessage({ type: "load" });
  }

  /**
   * Chooses where lines are made: the voice server (the default), this device's own voice, or the
   * natural voice that runs in the browser (downloaded when it is first chosen). Clips made for
   * the other engine are dropped. The device voice needs no worker: the mode is "basic" for it.
   */
  setEngine(engine: EngineChoice): void {
    if (this.choice === engine) return;
    this.choice = engine;
    for (const id of [...this.pending.keys()]) this.fail(id, new Error("The voice changed"));
    this.clips.clear();
    this.queue = [];
    this.busy.clear();
    if (!this.deps.worker) return;
    // Natural again only when the router says the engine is ready.
    this.setMode(engine === "device" ? "basic" : "loading");
    this.tell();
  }

  private tell(): void {
    this.told = this.choice;
    this.deps.worker?.postMessage({ type: "engine", engine: this.choice });
  }

  /** Makes one line's clip ahead of time, if the natural voice is ready. A reply's card calls this when a pointer or the keyboard reaches it. */
  prepareReply(text: string): void {
    const t = text.trim();
    if (t && this.mode === "natural") this.clip(t).promise.catch(() => {});
  }

  /** The same as `prepareReply`; kept for callers that use the old name. */
  prepare(text: string): void {
    this.prepareReply(text);
  }

  /**
   * Prepares the replies on screen: the first reply's clip now, since it is the one most often
   * tapped. The others are made when their card is hovered or focused (`prepareReply`), because
   * each clip costs a voice-server call and three replies make three calls whether or not they
   * are tapped. Clips for earlier replies that the worker hasn't started are dropped, so it never
   * works through replies nobody can tap any more; a reply still on screen keeps its place.
   */
  prepareReplies(texts: string[]): void {
    this.lastReplies = texts;
    if (this.mode !== "natural") return;
    const keep = new Set(texts.map((t) => this.keyFor(t.trim())));
    for (const job of this.queue.filter((j) => !j.urgent && !keep.has(j.key))) this.drop(job);
    if (texts.length && (this.deps.autoPrepare?.() ?? true)) this.prepareReply(texts[0]);
  }

  private replyWait(): number {
    const w = this.deps.naturalWaitMs;
    return (typeof w === "function" ? w() : w) ?? REPLY_WAIT_MS;
  }

  /** Speaks a reply in the current voice. A long line starts with its first part and waits the same time for each part after it. */
  speak(text: string): Promise<void> {
    return this.play(text, this.replyWait());
  }

  /**
   * Plays a sample of another voice without changing the current one. It waits for that
   * voice rather than playing the device's, and it is not a reply, so it emits
   * sampleStart/sampleEnd instead of start/end.
   */
  sample(text: string, as: VoiceOverride): Promise<void> {
    return this.play(text, SAMPLE_WAIT_MS, as);
  }

  stop(): void {
    const was = this.playing;
    this.token++;
    this.playing = null;
    this.setWaiting(false);
    this.deps.audio.stop();
    this.deps.basic.stop();
    if (was) this.emit(was.sample ? "sampleEnd" : "end", was.text);
  }

  private async play(text: string, waitMs: number, as?: VoiceOverride): Promise<void> {
    const t = text.trim();
    if (!t) return;
    this.stop();
    trace("voice.play");
    const token = ++this.token;
    const now = { text: t, sample: as !== undefined };
    this.playing = now;
    this.emit(now.sample ? "sampleStart" : "start", t);
    let sounded = false;
    const sounding = () => {
      if (sounded || now.sample) return;
      sounded = true;
      trace("voice.audioStart");
      this.emit("audioStart", t);
    };
    try {
      const natural = this.mode === "natural";
      let entry: Entry | null = null;
      if (natural) {
        entry = this.clip(t, as, true);
        // The sample picker shows its own "Preparing sample".
        if (entry.parts.length === 0 && !now.sample) this.setWaiting(true);
        if (!(await this.nextPart(entry, 0, waitMs))) entry = null;
      }
      if (token !== this.token) return;
      trace(entry ? "voice.clipReady" : "voice.clipMissed");
      this.setWaiting(false);
      if (entry) {
        let toldBackup = false;
        for (let i = 0; ; i++) {
          const clip = entry.parts[i];
          if (clip.backup && !toldBackup && !now.sample && this.source !== "down") {
            toldBackup = true;
            this.emit("backup", t);
          }
          sounding();
          await this.deps.audio.play(clip.samples, clip.sampleRate);
          if (token !== this.token) return;
          if (entry.value && i + 1 >= entry.value.length) break;
          // The next piece of a long line is usually made long before this one ends.
          const more = await this.nextPart(entry, i + 1, this.replyWait());
          if (token !== this.token) return;
          if (!more) {
            // The rest couldn't be made: the device voice says it, and the screen says so.
            if (!now.sample) this.emit("fallback", t);
            await this.deps.basic.speak(splitLine(t, MAX_LINE).slice(entry.covered).join(" "), as?.speed ?? this.deps.speed());
            break;
          }
        }
      } else {
        // Not silent: the screen says the device voice said it instead.
        if (natural && !now.sample) this.emit("fallback", t);
        sounding();
        await this.deps.basic.speak(t, as?.speed ?? this.deps.speed());
      }
    } finally {
      if (token === this.token && this.playing === now) {
        this.playing = null;
        this.emit(now.sample ? "sampleEnd" : "end", t);
      }
    }
  }

  /** Resolves true once the line has piece `i`, false if it fails, ends without it or `ms` pass first. */
  private nextPart(entry: Entry, i: number, ms: number): Promise<boolean> {
    return new Promise((resolve) => {
      const finish = (ok: boolean) => {
        clearTimeout(timer);
        entry.changed.delete(check);
        resolve(ok);
      };
      const check = () => {
        if (entry.parts.length > i) finish(true);
        else if (entry.failed || entry.value) finish(false);
      };
      const timer = setTimeout(() => finish(false), ms);
      entry.changed.add(check);
      check();
    });
  }

  /** The line can't be made: its promise rejects and anything waiting for a piece stops waiting. */
  private fail(id: number, err: Error): void {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    p.entry.failed = true;
    p.reject(err);
    for (const cb of [...p.entry.changed]) cb();
  }

  private emit<K extends keyof Events>(event: K, value: Events[K]): void {
    for (const cb of this.listeners[event]) cb(value);
  }

  private setMode(mode: VoiceMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.emit("mode", mode);
  }

  private setWaiting(on: boolean): void {
    if (this.waitingNow === on) return;
    this.waitingNow = on;
    this.emit("waiting", on);
  }

  private keyFor(text: string, as?: VoiceOverride): string {
    return `${as?.voice ?? this.deps.voice()}|${as?.speed ?? this.deps.speed()}|${text}`;
  }

  /** The clip for a line, made if needed. An urgent one (about to be said) goes to the front. */
  private clip(text: string, as?: VoiceOverride, urgent = false): Entry {
    const key = this.keyFor(text, as);
    const existing = this.clips.get(key);
    if (existing) {
      this.clips.delete(key);
      this.clips.set(key, existing);
      const waiting = this.queue.findIndex((j) => j.key === key);
      if (urgent && waiting >= 0) {
        this.queue.unshift({ ...this.queue.splice(waiting, 1)[0], urgent: true });
        // Now, not when a busy line settles: after idle that can be a whole cold start.
        this.pump();
      }
      // Already sent as a prepared reply and not answered yet: tell the worker it is now being said.
      const sent = this.busy.get(existing.id);
      if (urgent && sent && !sent.urgent) {
        sent.urgent = true;
        this.deps.worker?.postMessage({ type: "urgent", id: sent.id });
      }
      return existing;
    }
    const id = this.nextId++;
    const entry = { id, parts: [], covered: 0, failed: false, changed: new Set<() => void>() } as Partial<Entry> as Entry;
    entry.promise = new Promise<Clip[]>((resolve, reject) =>
      this.pending.set(id, {
        entry,
        // Set at once, so a line said right after its clip arrives doesn't wait a tick.
        resolve: (value) => resolve((entry.value = value)),
        reject,
      }),
    );
    entry.promise.catch(() => this.clips.get(key) === entry && this.clips.delete(key));
    this.clips.set(key, entry);
    while (this.clips.size > (this.deps.cacheSize ?? CLIP_CACHE_SIZE)) this.clips.delete(this.clips.keys().next().value as string);
    const job: Job = { id, key, text, voice: as?.voice ?? this.deps.voice(), speed: as?.speed ?? this.deps.speed(), urgent };
    if (urgent) this.queue.unshift(job);
    else this.queue.push(job);
    this.pump();
    return entry;
  }

  /** Sends queued clips while the worker has room. */
  private pump(): void {
    if (!this.deps.worker) return;
    const cap = this.deps.parallel ?? 1;
    // With the router (parallel > 1), a line being said never waits for a slot: the router may be
    // holding prepared replies until Chatterbox wakes, and it sends urgent lines to the backup.
    // A one-at-a-time worker keeps its cap; sending early wouldn't make the line sooner.
    while (this.queue.length && (this.busy.size < cap || (cap > 1 && this.queue[0].urgent))) {
      const job = this.queue.shift()!;
      this.busy.set(job.id, job);
      this.deps.worker.postMessage({ type: "generate", id: job.id, text: job.text, voice: job.voice, speed: job.speed, urgent: job.urgent });
    }
  }

  /** Takes a clip the worker hasn't started off the queue. */
  private drop(job: Job): void {
    this.queue = this.queue.filter((j) => j !== job);
    this.fail(job.id, new Error("dropped"));
  }

  /** A clip finished or failed: the worker has room for the next one. */
  private settled(id: number): void {
    this.busy.delete(id);
    this.pump();
  }

  private onWorkerMessage(msg: VoiceWorkerMessage): void {
    switch (msg.type) {
      case "ready":
        if (this.choice !== "device") this.setMode("natural");
        return;
      case "progress":
        this.emit("progress", msg.value);
        return;
      case "capped":
        this.capped = true;
        return;
      case "audio": {
        if (!msg.backup) this.capped = false;
        const last = !msg.part || msg.part.to >= msg.part.of;
        const p = this.pending.get(msg.id);
        if (p) {
          const { entry } = p;
          entry.parts.push({ samples: msg.samples, sampleRate: msg.sampleRate, ...(msg.backup ? { backup: true } : {}) });
          entry.covered = msg.part?.to ?? Number.POSITIVE_INFINITY;
          if (last) {
            this.pending.delete(msg.id);
            p.resolve([...entry.parts]);
          }
          for (const cb of [...entry.changed]) cb();
        }
        // A long line keeps its place with the worker until its last piece.
        if (last) this.settled(msg.id);
        return;
      }
      case "error": {
        if (msg.id === undefined) {
          this.setMode("basic");
          for (const id of [...this.pending.keys()]) this.fail(id, new Error(msg.message));
          this.clips.clear();
          this.queue = [];
          this.busy.clear();
          return;
        }
        this.fail(msg.id, new Error(msg.message));
        this.settled(msg.id);
        return;
      }
      case "source": {
        this.source = msg.source;
        this.emit("source", msg.source);
        if (msg.source === "awake") {
          // Never replay a backup clip once the chosen voice is available.
          for (const [key, entry] of this.clips) if (entry.value?.some((c) => c.backup)) this.clips.delete(key);
          this.prepareReplies(this.lastReplies);
        }
        return;
      }
    }
  }
}

import { trace } from "@/lib/perf/trace";
import { en } from "@/lib/language-packs/en";
import type { WorkerLike } from "@/lib/worker-like";
import { DEFAULT_VOICE, engineOf, speakVoice, speedValue, voiceId, type VoiceChoice, type EngineChoice } from "./choices";
import { decodeClip, isCompressed } from "./decode";
import { clearSoundFailure, noteSpeechStarted, reportSoundFailure, SPEECH_START_MS } from "@/harness/input/sound-state";
import { AFTER_CANCEL_MS, canSpeak, localVoice, STOPPED } from "@/harness/emergency/speak";
import { fetchWithSession } from "@/lib/session-client";
import { VoiceEngine, type AudioOut, type BasicSpeech } from "./engine";
import { startKeepWarm, type KeepWarm } from "./keep-warm";
import { SpeakError, VoiceRouter } from "./router";
import { setStandIn, STAND_IN_HEADER, standInKnown } from "./stand-in";
import type { Pcm } from "./wav";

/** The page's one audio context, made on first use. */
let context: AudioContext | null = null;
function audioContext(): AudioContext {
  return (context ??= new AudioContext());
}

/**
 * iOS Safari keeps an audio context silent until a sound is started inside a gesture it counts as
 * unlocking, and a reply's clip is usually played later than that. Which gestures count differs
 * (a touch's pointerdown may not; its pointerup, touchend and click do), and a resume() made in the
 * wrong one stays pending. So every one of those events, and key presses, in the capture phase (so
 * nothing on the page can hide them), resumes the context and plays a one-sample silent buffer, until
 * the context is running. Returns a function that stops listening.
 */
export function unlockAudioOnFirstGesture(getContext: () => AudioContext | null, target: Document = document): () => void {
  const events = ["pointerdown", "pointerup", "click", "touchend", "keydown"] as const;
  const stop = () => events.forEach((type) => target.removeEventListener(type, unlock, true));
  function unlock() {
    let ctx: AudioContext | null = null;
    try {
      ctx = getContext();
    } catch {
      // No Web Audio.
    }
    if (!ctx) return stop();
    const context = ctx;
    try {
      void context.resume().then(
        () => context.state === "running" && stop(),
        () => {},
      );
      const node = context.createBufferSource();
      node.buffer = context.createBuffer(1, 1, 22050);
      node.connect(context.destination);
      node.start(0);
    } catch {
      // A browser that won't unlock yet: the next gesture tries again, and nothing here breaks.
    }
  }
  events.forEach((type) => target.addEventListener(type, unlock, { capture: true }));
  return stop;
}

export function webAudioOut(): AudioOut {
  let source: AudioBufferSourceNode | null = null;
  let finishCurrent: (() => void) | null = null;
  return {
    play(samples, sampleRate) {
      const ctx = audioContext();
      void ctx.resume();
      this.stop();
      const buffer = ctx.createBuffer(1, samples.length, sampleRate);
      buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.connect(ctx.destination);
      source = node;
      return new Promise<void>((resolve) => {
        finishCurrent = resolve;
        node.onended = () => {
          if (source === node) source = null;
          resolve();
        };
        node.start();
      });
    },
    stop() {
      if (source) {
        const node = source;
        source = null;
        try {
          node.stop();
        } catch {
          // already stopped
        }
      }
      finishCurrent?.();
      finishCurrent = null;
    },
  };
}

/**
 * The device's own voice. It prefers a voice that runs on the device (a cloud one fails offline), waits a moment after
 * a cancel() (Chrome drops a speak() made in the same moment) and, when the device cannot speak the line (an error, or
 * nothing started within 2 s), says so on screen and rejects, so the line is not counted as said.
 */
export function browserBasicSpeech(lang = en.bcp47): BasicSpeech {
  let cancelledAt = 0;
  /** What ends the line being spoken, if one is: used by stop(). */
  let endActive: (() => void) | null = null;
  return {
    speak(text, rate) {
      return new Promise<void>((resolve, reject) => {
        if (!canSpeak()) {
          reportSoundFailure();
          reject(new Error("no speech"));
          return;
        }
        let timer: ReturnType<typeof setTimeout> | undefined;
        const finish = (error?: boolean) => {
          clearTimeout(timer);
          if (endActive === finish) endActive = null;
          if (error) {
            reportSoundFailure();
            reject(new Error("speech failed"));
          } else resolve();
        };
        endActive = finish;
        const begin = () => {
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.lang = lang;
          utterance.rate = rate;
          const voice = localVoice(lang);
          if (voice) {
            utterance.voice = voice;
            utterance.lang = voice.lang;
          }
          utterance.onstart = () => {
            clearTimeout(timer);
            clearSoundFailure();
            noteSpeechStarted();
          };
          utterance.onend = () => finish();
          utterance.onerror = (e) => finish(!STOPPED.has((e as SpeechSynthesisErrorEvent | undefined)?.error ?? ""));
          timer = setTimeout(() => {
            if (typeof speechSynthesis === "undefined" || speechSynthesis.speaking) return;
            speechSynthesis.cancel();
            finish(true);
          }, SPEECH_START_MS);
          speechSynthesis.speak(utterance);
        };
        const wait = AFTER_CANCEL_MS - (Date.now() - cancelledAt);
        if (wait > 0) timer = setTimeout(begin, wait);
        else begin();
      });
    },
    stop() {
      const end = endActive;
      endActive = null;
      if (typeof speechSynthesis !== "undefined") {
        speechSynthesis.cancel();
        cancelledAt = Date.now();
      }
      end?.();
    },
  };
}

/** The open profile's or demo's voice; the conversation screen sets it. */
let current: { voice: string; fallback: string; speed: number; engine: EngineChoice } = { voice: voiceId(DEFAULT_VOICE), fallback: voiceId(DEFAULT_VOICE), speed: speedValue(DEFAULT_VOICE), engine: "server" };

export function setCurrentVoice(choice: VoiceChoice): void {
  current = { voice: speakVoice(choice), fallback: voiceId(choice), speed: speedValue(choice), engine: engineOf(choice) };
  engine?.setEngine(current.engine);
}

type AudioFormat = "opus" | "mp3" | "wav";
/** Where to go when the browser can't decode what it asked for. */
const NEXT_FORMAT: Record<AudioFormat, AudioFormat | null> = { opus: "mp3", mp3: "wav", wav: null };
let audioFormat: AudioFormat | null = null;

/** Ogg Opus, several times smaller than WAV, only where the browser says it plays it (not Safari); MP3 otherwise. */
export function preferredFormat(): AudioFormat {
  try {
    return typeof Audio !== "undefined" && new Audio().canPlayType("audio/ogg; codecs=opus") ? "opus" : "mp3";
  } catch {
    return "mp3";
  }
}

/** What the route said went wrong (`{"error":"paused"}`), if it said. */
async function reasonOf(res: Response): Promise<string | undefined> {
  try {
    const body = (await res.json()) as { error?: unknown } | null;
    return typeof body?.error === "string" ? body.error : undefined;
  } catch {
    return undefined;
  }
}

/**
 * One line from the voice server, through OnBeat's own route, as samples. It asks for a compressed
 * clip and plays whatever Content-Type comes back (a server from before formats sends WAV). If the
 * browser can't decode what it asked for, it asks for the next format down, now and from then on.
 */
export async function speakViaServer(req: { text: string; voice: string; speed: number }, signal: AbortSignal): Promise<Pcm> {
  for (;;) {
    const format: AudioFormat = (audioFormat ??= preferredFormat());
    trace("speak.fetch");
    const res = await fetchWithSession("/api/speak", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...req, format, ...(req.voice.startsWith("eleven:") ? { fallback: current.fallback } : {}) }), signal });
    if (!res.ok) throw new SpeakError(res.status, await reasonOf(res));
    const type = res.headers.get("content-type") ?? "";
    // A body that doesn't arrive is a network failure, not a format the browser can't decode.
    trace("speak.headers", { status: res.status });
    const bytes = await res.arrayBuffer();
    trace("speak.bytes", { bytes: bytes.byteLength });
    try {
      const pcm = await decodeClip(bytes, type);
      trace("speak.decoded");
      return pcm;
    } catch (err) {
      const next = NEXT_FORMAT[format];
      if (!isCompressed(type) || !next || signal.aborted) throw err;
      // Another line may have moved the format on while this one was decoding.
      if (audioFormat === format) audioFormat = next;
    }
  }
}

/** Set once the warm call is refused with 503 paused or unconfigured; no more warm calls this session. */
let warmRefusal: string | null = null;
/** For tests. */
export function resetWarmRefusal(): void {
  warmRefusal = null;
}

/**
 * Starts the voice server; true once it answers that it's ready, false when it is down or doesn't
 * answer within a minute. Rejects with a SpeakError when the call was refused (4xx: no session, rate
 * limited; 503 that says the voice is paused or not set up): that is a refusal, not an outage.
 */
export async function warmServer(): Promise<boolean> {
  // The server already said the voice is paused or not set up: that holds for the session, so don't ask again.
  if (warmRefusal) throw new SpeakError(503, warmRefusal);
  let res: Response;
  try {
    // The route gives a cold start 55 s; a stalled connection must not leave the voice waking.
    res = await fetchWithSession("/api/speak?warm=1", { method: "POST", signal: AbortSignal.timeout(60_000) });
  } catch {
    return false;
  }
  if (res.status >= 400 && res.status < 500) throw new SpeakError(res.status, await reasonOf(res));
  if (res.status === 503) {
    const reason = await reasonOf(res);
    if (reason === "paused" || reason === "unconfigured") {
      warmRefusal = reason;
      setStandIn(false);
      throw new SpeakError(503, reason);
    }
  }
  // Not set up is a plain 200 { status: "unconfigured" } (no error in the console): the same refusal as the 503 that says so, for the session.
  if (res.status === 200 && (await res.clone().json().catch(() => null))?.status === "unconfigured") {
    warmRefusal = "unconfigured";
    setStandIn(false);
    throw new SpeakError(503, "unconfigured");
  }
  // Whether OnBeat voices are spoken by ElevenLabs here: the answer the Settings and privacy copy go by.
  if (res.ok) setStandIn(res.headers.get(STAND_IN_HEADER) === "1");
  return res.ok;
}

/** A worker made on its first message, so its code (and Kokoro's ~90 MB model) isn't fetched until a line needs it. */
export function lazyWorker(make: () => WorkerLike): WorkerLike {
  let worker: WorkerLike | null = null;
  const lazy: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage(message, transfer) {
      if (!worker) {
        worker = make();
        worker.onmessage = (e) => lazy.onmessage?.(e);
        // A script that fails to load, or a worker that dies (for memory, say), reaches the router.
        worker.onerror = (e) => lazy.onerror?.(e);
      }
      worker.postMessage(message, transfer);
    },
    terminate() {
      worker?.terminate();
      worker = null;
    },
  };
  return lazy;
}

/**
 * How long a reply waits for an ElevenLabs line before the device voice says it. The line goes through our route to ElevenLabs
 * (a cold function and the first voice list can add a second or two the first time); the 2 s for the voice server is too short for it.
 */
const ELEVEN_REPLY_WAIT_MS = 4000;

/** The browser's data saver is on: a big download isn't welcome. */
function dataSaverOn(): boolean {
  return typeof navigator !== "undefined" && (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
}

let engine: VoiceEngine | null = null;
let keepWarm: KeepWarm | null = null;
let hearingOn = false;

/** Something that makes a spoken line likely soon (typing, a line said): keeps the voice server awake, or wakes it if it had been left to sleep. */
export function noteVoiceActivity(): void {
  // Only the voice server sleeps; the other voices have nothing to keep awake.
  if (current.engine === "server") keepWarm?.touch();
}

/** Hearing is on or off. While it is on the voice server is kept awake, as the other person's words are what lines answer. */
export function setHearingOn(on: boolean): void {
  hearingOn = on;
  if (on) noteVoiceActivity();
}

export function getBrowserVoice(): VoiceEngine {
  if (engine) return engine;
  if (typeof document !== "undefined") unlockAudioOnFirstGesture(audioContext);
  // Kokoro, the backup voice, is made (and its model downloaded) as soon as the wake call at start is refused or fails, or a line fails: so the first line does not wait for the model. Never on a data saver.
  const kokoro =
    typeof Worker === "undefined" ? null : lazyWorker(() => new Worker(new URL("../../workers/voice.worker.ts", import.meta.url), { type: "module" }));
  // The engine's load() sends the wake call, so the voice server starts when the app opens.
  const worker = new VoiceRouter({ kokoro, speak: speakViaServer, warm: warmServer, fallbackVoice: () => current.fallback, canDownload: () => !dataSaverOn() });
  // The server is stopped 300 s after its last line. A ping that works counts as activity for the router too,
  // or its own 5-minute idle check would wake an awake server (and say so on screen) before the next line.
  // Pings go on only while someone is doing something (a line spoken, typing, hearing on): 10 idle minutes stop them.
  if (typeof document !== "undefined")
    keepWarm = startKeepWarm({
      ping: async () => {
        // A refusal counts as a failed ping, like any other.
        const ok = await warmServer().catch(() => false);
        if (ok) worker.warmed();
        return ok;
      },
      active: () => hearingOn && current.engine === "server",
    });
  engine = new VoiceEngine({ worker, audio: webAudioOut(), basic: browserBasicSpeech(), voice: () => current.voice, speed: () => current.speed, parallel: 3, naturalWaitMs: () => (current.engine === "server" && (current.voice.startsWith("eleven:") || standInKnown()) ? ELEVEN_REPLY_WAIT_MS : 2000), autoPrepare: () => !dataSaverOn() });
  engine.on("start", noteVoiceActivity);
  // A profile opened before the engine existed: its choice applies from the first line.
  engine.setEngine(current.engine);
  return engine;
}

import { en } from "@/lib/language-packs/en";
import type { WorkerLike } from "@/lib/worker-like";
import { DEFAULT_VOICE, speedValue, voiceId, type VoiceChoice } from "./choices";
import { decodeClip, isCompressed } from "./decode";
import { VoiceEngine, type AudioOut, type BasicSpeech } from "./engine";
import { startKeepWarm } from "./keep-warm";
import { SpeakError, VoiceRouter } from "./router";
import type { Pcm } from "./wav";

/** The page's one audio context, made on first use. */
let context: AudioContext | null = null;
function audioContext(): AudioContext {
  return (context ??= new AudioContext());
}

/**
 * iOS Safari keeps an audio context silent until a sound is started inside a tap or a key press,
 * and a reply's clip is usually played later than that. On the first pointerdown or keydown
 * (capture phase, so nothing on the page can hide it), resume the context and play a one-sample
 * silent buffer; after that the context stays unlocked. Returns a function that stops listening.
 */
export function unlockAudioOnFirstGesture(getContext: () => AudioContext | null, target: Document = document): () => void {
  const events = ["pointerdown", "keydown"] as const;
  const stop = () => events.forEach((type) => target.removeEventListener(type, unlock, true));
  function unlock() {
    stop();
    try {
      const ctx = getContext();
      if (!ctx) return;
      void ctx.resume().catch(() => {});
      const node = ctx.createBufferSource();
      node.buffer = ctx.createBuffer(1, 1, 22050);
      node.connect(ctx.destination);
      node.start(0);
    } catch {
      // No Web Audio, or a browser that won't unlock: nothing to do here, and nothing to break.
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

export function browserBasicSpeech(lang = en.bcp47): BasicSpeech {
  return {
    speak(text, rate) {
      return new Promise<void>((resolve) => {
        if (typeof speechSynthesis === "undefined") {
          resolve();
          return;
        }
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = lang;
        utterance.rate = rate;
        utterance.onend = () => resolve();
        utterance.onerror = () => resolve();
        speechSynthesis.speak(utterance);
      });
    },
    stop() {
      if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    },
  };
}


/** The open profile's or demo's voice; the conversation screen sets it. */
let current = { voice: voiceId(DEFAULT_VOICE), speed: speedValue(DEFAULT_VOICE) };

export function setCurrentVoice(choice: VoiceChoice): void {
  current = { voice: voiceId(choice), speed: speedValue(choice) };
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

/**
 * One line from the voice server, through OnBeat's own route, as samples. It asks for a compressed
 * clip and plays whatever Content-Type comes back (a server from before formats sends WAV). If the
 * browser can't decode what it asked for, it asks for the next format down, now and from then on.
 */
export async function speakViaServer(req: { text: string; voice: string; speed: number }, signal: AbortSignal): Promise<Pcm> {
  for (;;) {
    const format: AudioFormat = (audioFormat ??= preferredFormat());
    const res = await fetch("/api/speak", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...req, format }), signal });
    if (!res.ok) throw new SpeakError(res.status);
    const type = res.headers.get("content-type") ?? "";
    // A body that doesn't arrive is a network failure, not a format the browser can't decode.
    const bytes = await res.arrayBuffer();
    try {
      return await decodeClip(bytes, type);
    } catch (err) {
      const next = NEXT_FORMAT[format];
      if (!isCompressed(type) || !next || signal.aborted) throw err;
      // Another line may have moved the format on while this one was decoding.
      if (audioFormat === format) audioFormat = next;
    }
  }
}

/** Starts the voice server; true once it answers that it's ready, false after a minute. */
export async function warmServer(): Promise<boolean> {
  try {
    // The route gives a cold start 55 s; a stalled connection must not leave the voice waking.
    return (await fetch("/api/speak?warm=1", { method: "POST", signal: AbortSignal.timeout(60_000) })).ok;
  } catch {
    return false;
  }
}

/** A worker made on its first message, so its code (and Kokoro's ~90 MB model) isn't fetched until a line needs it. */
export function lazyWorker(make: () => WorkerLike): WorkerLike {
  let worker: WorkerLike | null = null;
  const lazy: WorkerLike = {
    onmessage: null,
    postMessage(message, transfer) {
      if (!worker) {
        worker = make();
        worker.onmessage = (e) => lazy.onmessage?.(e);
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

/** The browser's data saver is on: a big download isn't welcome. */
function dataSaverOn(): boolean {
  return typeof navigator !== "undefined" && (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
}

let engine: VoiceEngine | null = null;

export function getBrowserVoice(): VoiceEngine {
  if (engine) return engine;
  if (typeof document !== "undefined") unlockAudioOnFirstGesture(audioContext);
  // Kokoro, the backup voice, is only made (and its model only downloaded) after the voice server has failed once.
  const kokoro =
    typeof Worker === "undefined" ? null : lazyWorker(() => new Worker(new URL("../../workers/voice.worker.ts", import.meta.url), { type: "module" }));
  // The engine's load() sends the wake call, so the voice server starts when the app opens.
  const worker = new VoiceRouter({ kokoro, speak: speakViaServer, warm: warmServer, canDownload: () => !dataSaverOn() });
  // The server is stopped 300 s after its last line. A ping that works counts as activity for the router too,
  // or its own 5-minute idle check would wake an awake server (and say so on screen) before the next line.
  if (typeof document !== "undefined")
    startKeepWarm({
      ping: async () => {
        const ok = await warmServer();
        if (ok) worker.warmed();
        return ok;
      },
    });
  engine = new VoiceEngine({ worker, audio: webAudioOut(), basic: browserBasicSpeech(), voice: () => current.voice, speed: () => current.speed, parallel: 3 });
  return engine;
}

/**
 * Says the emergency message with the device's own voice (the browser's speech synthesis), never
 * OnBeat's voice service: it must work with no network and no sign-in.
 *
 * Some browsers list voices that are fetched from a server (`localService` false). Those fail offline, so
 * only a voice that runs on the device is chosen. If the device still fails, it tries once more with no
 * language and no chosen voice, which is the browser's own default.
 */

export function canSpeak(): boolean {
  return typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";
}

/** After cancel(), Chrome drops a speak() made in the same moment. */
const AFTER_CANCEL_MS = 60;

/** Errors that mean someone stopped it, not that the device could not speak. */
const STOPPED = new Set(["interrupted", "canceled"]);

const tag = (lang: string) => lang.toLowerCase().replace(/_/g, "-");

/** A voice that runs on this device, for the language if there is one, else for the same language, else any. */
function localVoice(lang: string): SpeechSynthesisVoice | undefined {
  let voices: SpeechSynthesisVoice[] = [];
  try {
    voices = speechSynthesis.getVoices?.() ?? [];
  } catch {
    return undefined;
  }
  const local = voices.filter((v) => v.localService);
  const want = tag(lang);
  const language = want.split("-")[0];
  return local.find((v) => tag(v.lang) === want) ?? local.find((v) => want && tag(v.lang).split("-")[0] === language) ?? local[0];
}

let waiting: ReturnType<typeof setTimeout> | undefined;

/** Starts the message now, replacing anything the device was already saying. False when this device has no voice. */
export function speakEmergency(message: string, lang: string, onEnd?: () => void): boolean {
  if (!canSpeak()) return false;
  clearTimeout(waiting);

  const start = (retry: boolean) => {
    const utterance = new SpeechSynthesisUtterance(message);
    if (!retry) {
      const voice = localVoice(lang);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } else if (lang) utterance.lang = lang;
    }
    utterance.onend = () => onEnd?.();
    utterance.onerror = (e) => {
      if (!retry && !STOPPED.has((e as SpeechSynthesisErrorEvent | undefined)?.error ?? "")) start(true);
      else onEnd?.();
    };
    speechSynthesis.speak(utterance);
  };

  if (speechSynthesis.speaking || speechSynthesis.pending) {
    speechSynthesis.cancel();
    waiting = setTimeout(() => start(false), AFTER_CANCEL_MS);
  } else start(false);
  return true;
}

export function stopEmergency(): void {
  clearTimeout(waiting);
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
}

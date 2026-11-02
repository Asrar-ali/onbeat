/**
 * Says the emergency message with the device's own voice (the browser's speech synthesis), never
 * OnBeat's voice service: it must work with no network and no sign-in.
 */

export function canSpeak(): boolean {
  return typeof speechSynthesis !== "undefined" && typeof SpeechSynthesisUtterance !== "undefined";
}

/** Starts the message now, replacing anything the device was already saying. False when this device has no voice. */
export function speakEmergency(message: string, lang: string, onEnd?: () => void): boolean {
  if (!canSpeak()) return false;
  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(message);
  if (lang) utterance.lang = lang;
  utterance.onend = () => onEnd?.();
  utterance.onerror = () => onEnd?.();
  speechSynthesis.speak(utterance);
  return true;
}

export function stopEmergency(): void {
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
}

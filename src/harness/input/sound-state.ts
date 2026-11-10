/**
 * Whether the last line could not be played. The voice and the Emergency button report here; the screen shows
 * "Couldn't play the sound" (see SoundNotices). Holds no words, only that it failed.
 */

export const SOUND_FAILED_TEXT = "Couldn't play the sound";
export const SOUND_LOCKED_TEXT = "Press any key or tap once to turn on sound";
/** A line that has not started speaking this long after it was handed to the device has failed. */
export const SPEECH_START_MS = 2000;

let failed = false;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (failed === next) return;
  failed = next;
  listeners.forEach((cb) => cb());
}

export const soundFailed = (): boolean => failed;
export const reportSoundFailure = (): void => set(true);
export const clearSoundFailure = (): void => set(false);
export function subscribeSound(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

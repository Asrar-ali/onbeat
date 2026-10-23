import { decodeWav, type Pcm } from "./wav";

/** True for the Content-Types the browser has to decode (Ogg Opus, MP3); anything else is read as a WAV. */
export function isCompressed(contentType: string): boolean {
  const type = contentType.split(";")[0].trim().toLowerCase();
  return type === "audio/ogg" || type === "audio/mpeg";
}

/**
 * The voice server's clip as samples the engine can play, by the Content-Type that came back:
 * a WAV is read here, Ogg Opus and MP3 by the browser's decoder. Throws on a clip that can't be
 * decoded or is empty.
 */
export async function decodeClip(buffer: ArrayBuffer, contentType: string): Promise<Pcm> {
  if (!isCompressed(contentType)) return decodeWav(buffer);
  // Not the live audio context: that one waits for a tap, and a clip may be made before there is one.
  const Offline = globalThis.OfflineAudioContext ?? (globalThis as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!Offline) throw new Error("this browser can't decode compressed audio");
  const audio = await new Offline(1, 1, 24000).decodeAudioData(buffer);
  if (audio.length < 1) throw new Error("empty clip");
  const samples = new Float32Array(audio.length);
  for (let ch = 0; ch < audio.numberOfChannels; ch++) {
    const data = audio.getChannelData(ch);
    for (let i = 0; i < samples.length; i++) samples[i] += data[i] / audio.numberOfChannels;
  }
  return { samples, sampleRate: audio.sampleRate };
}

import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeClip, isCompressed } from "./decode";

afterEach(() => vi.unstubAllGlobals());

/** A 16-bit mono WAV of `n` samples, all `value`. */
function wav(n = 4, value = 16384, rate = 24000): ArrayBuffer {
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const text = (at: number, s: string) => [...s].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)));
  text(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); text(8, "WAVE"); text(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); text(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, value, true);
  return buf;
}

/** A browser decoder that returns a stereo clip, and records what it was given. */
function stubDecoder(channels: number[][] = [[0.5, 0.5, 0.5], [-0.5, 0.5, 0]], sampleRate = 24000) {
  const decoded: ArrayBuffer[] = [];
  class FakeOfflineAudioContext {
    constructor(readonly channels: number, readonly length: number, readonly sampleRate: number) {}
    async decodeAudioData(data: ArrayBuffer) {
      decoded.push(data);
      return { length: channels[0].length, sampleRate, numberOfChannels: channels.length, getChannelData: (i: number) => Float32Array.from(channels[i]) };
    }
  }
  vi.stubGlobal("OfflineAudioContext", FakeOfflineAudioContext);
  return decoded;
}

describe("decodeClip", () => {
  it("reads a WAV response itself, whatever the format that was asked for", async () => {
    const decoded = stubDecoder();
    const { samples, sampleRate } = await decodeClip(wav(4, 16384), "audio/wav");
    expect(sampleRate).toBe(24000);
    expect([...samples]).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(decoded).toHaveLength(0);
  });

  it("reads a WAV with a missing or unfamiliar Content-Type as a WAV", async () => {
    expect((await decodeClip(wav(2), "")).samples).toHaveLength(2);
    expect((await decodeClip(wav(2), "audio/x-wav")).samples).toHaveLength(2);
  });

  it("has the browser decode Ogg Opus and MP3, mixing channels down to one", async () => {
    const decoded = stubDecoder();
    const bytes = new Uint8Array([79, 103, 103, 83]).buffer;
    for (const type of ["audio/ogg", "audio/mpeg", "audio/ogg; codecs=opus"]) {
      const clip = await decodeClip(bytes.slice(0), type);
      expect(clip.sampleRate).toBe(24000);
      expect([...clip.samples]).toEqual([0, 0.5, 0.25]);
    }
    expect(decoded).toHaveLength(3);
  });

  it("fails on a clip that decodes to nothing, so it isn't played as silence", async () => {
    stubDecoder([[]]);
    await expect(decodeClip(new ArrayBuffer(8), "audio/mpeg")).rejects.toThrow("empty clip");
  });

  it("fails clearly when the browser has no decoder", async () => {
    vi.stubGlobal("OfflineAudioContext", undefined);
    await expect(decodeClip(new ArrayBuffer(8), "audio/ogg")).rejects.toThrow(/decode/);
  });

  it("says which Content-Types need the browser's decoder", () => {
    expect(["audio/ogg", "audio/mpeg", "AUDIO/OGG; codecs=opus"].map(isCompressed)).toEqual([true, true, true]);
    expect(["audio/wav", "audio/x-wav", "", "text/html"].map(isCompressed)).toEqual([false, false, false, false]);
  });
});

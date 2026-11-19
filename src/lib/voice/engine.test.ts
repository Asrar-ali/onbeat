import { describe, expect, it, vi } from "vitest";
import { VoiceEngine, type AudioOut, type BasicSpeech } from "./engine";
import type { VoiceWorkerMessage, VoiceWorkerRequest } from "./messages";
import type { WorkerLike } from "@/lib/worker-like";

class FakeWorker implements WorkerLike {
  sent: VoiceWorkerRequest[] = [];
  onmessage: ((e: MessageEvent) => void) | null = null;
  postMessage(m: unknown) {
    this.sent.push(m as VoiceWorkerRequest);
  }
  terminate() {}
  emit(m: VoiceWorkerMessage) {
    this.onmessage?.({ data: m } as MessageEvent);
  }
  lastGenerate() {
    return this.sent.filter((m) => m.type === "generate").at(-1) as Extract<VoiceWorkerRequest, { type: "generate" }>;
  }
}

function fakeAudio() {
  const played: number[] = [];
  let finish: (() => void) | null = null;
  const audio: AudioOut = {
    play: vi.fn((samples: Float32Array) => {
      played.push(samples.length);
      return new Promise<void>((r) => (finish = r));
    }),
    stop: vi.fn(() => finish?.()),
  };
  return { audio, played, finish: () => finish?.() };
}

function fakeBasic() {
  const spoken: string[] = [];
  const calls: [string, number][] = [];
  const basic: BasicSpeech = {
    speak: vi.fn(async (t: string, rate: number) => {
      spoken.push(t);
      calls.push([t, rate]);
    }),
    stop: vi.fn(),
  };
  return { basic, spoken, calls };
}

/** The replies on screen, then a pointer or the keyboard reaching each of the others. */
function hover(v: VoiceEngine, replies: string[]) {
  v.prepareReplies(replies);
  for (const text of replies.slice(1)) v.prepareReply(text);
}

const deps = (worker: WorkerLike | null, audio: AudioOut, basic: BasicSpeech) => ({
  worker,
  audio,
  basic,
  voice: () => "af_heart",
  speed: () => 1,
  naturalWaitMs: 50,
});

describe("VoiceEngine used-up day", () => {
  it("knows when the day's allowance is used up, until a line is made in the chosen voice again", () => {
    const w = new FakeWorker();
    const { audio } = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine(deps(w, audio, basic));
    expect(v.capped).toBe(false);
    w.emit({ type: "capped" });
    expect(v.capped).toBe(true);
    // A backup voice's clip is not the chosen voice coming back.
    w.emit({ type: "audio", id: 99, samples: new Float32Array(1), sampleRate: 24000, backup: true });
    expect(v.capped).toBe(true);
    w.emit({ type: "audio", id: 99, samples: new Float32Array(1), sampleRate: 24000 });
    expect(v.capped).toBe(false);
  });
});

describe("VoiceEngine", () => {
  it("uses the basic voice while loading", async () => {
    const w = new FakeWorker();
    const { audio } = fakeAudio();
    const { basic, spoken } = fakeBasic();
    const v = new VoiceEngine(deps(w, audio, basic));
    v.load();
    await v.speak("Hello");
    expect(spoken).toEqual(["Hello"]);
    expect(v.mode).toBe("loading");
  });

  it("switches to basic when there is no worker or loading fails", () => {
    const { audio } = fakeAudio();
    const { basic } = fakeBasic();
    const none = new VoiceEngine(deps(null, audio, basic));
    none.load();
    expect(none.mode).toBe("basic");

    const w = new FakeWorker();
    const modes: string[] = [];
    const v = new VoiceEngine(deps(w, audio, basic));
    v.on("mode", (m) => modes.push(m));
    v.load();
    w.emit({ type: "error", message: "download failed" });
    expect(v.mode).toBe("basic");
    expect(modes).toEqual(["basic"]);
  });

  it("prepares audio once and plays it from cache", async () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine(deps(w, a.audio, basic));
    v.load();
    w.emit({ type: "ready" });
    v.prepareReply("Large, please.");
    v.prepareReply("Large, please.");
    expect(w.sent.filter((m) => m.type === "generate")).toHaveLength(1);
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(10), sampleRate: 24000 });
    const done = v.speak("Large, please.");
    await vi.waitFor(() => expect(a.played).toEqual([10]));
    a.finish();
    await done;
  });

  it("uses the device voice and says so when the chosen voice takes too long", async () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic, spoken } = fakeBasic();
    const v = new VoiceEngine(deps(w, a.audio, basic));
    const fellBack: string[] = [];
    v.on("fallback", (t) => fellBack.push(t));
    v.load();
    w.emit({ type: "ready" });
    await v.speak("Slow one");
    expect(spoken).toEqual(["Slow one"]);
    expect(fellBack).toEqual(["Slow one"]);
  });

  it("uses the device voice and says so when the clip fails", async () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic, spoken } = fakeBasic();
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), naturalWaitMs: 5000 });
    const fellBack: string[] = [];
    v.on("fallback", (t) => fellBack.push(t));
    v.load();
    w.emit({ type: "ready" });
    const done = v.speak("Broken");
    w.emit({ type: "error", id: w.lastGenerate().id, message: "boom" });
    await done;
    expect(spoken).toEqual(["Broken"]);
    expect(fellBack).toEqual(["Broken"]);
  });

  it("falls back to the device voice after 2,000 ms when the clip isn't ready", async () => {
    vi.useFakeTimers();
    try {
      const w = new FakeWorker();
      const a = fakeAudio();
      const { basic, spoken } = fakeBasic();
      // No naturalWaitMs: the default wait is the one under test.
      const v = new VoiceEngine({ worker: w, audio: a.audio, basic, voice: () => "af_heart", speed: () => 1 });
      const fellBack: string[] = [];
      v.on("fallback", (t) => fellBack.push(t));
      v.load();
      w.emit({ type: "ready" });
      void v.speak("Slow one");
      await vi.advanceTimersByTimeAsync(1_900);
      expect(spoken).toEqual([]);
      await vi.advanceTimersByTimeAsync(200);
      expect(spoken).toEqual(["Slow one"]);
      expect(fellBack).toEqual(["Slow one"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives a line made in parts the same wait for its first part, not one wait per part", async () => {
    vi.useFakeTimers();
    try {
      const w = new FakeWorker();
      const a = fakeAudio();
      const { basic, spoken } = fakeBasic();
      const v = new VoiceEngine({ ...deps(w, a.audio, basic), naturalWaitMs: 5000 });
      v.load();
      w.emit({ type: "ready" });
      // 700 characters: three parts of at most 300.
      const long = Array.from({ length: 70 }, () => "Word word.").join(" ").slice(0, 700);
      void v.speak(long);
      await vi.advanceTimersByTimeAsync(4_900);
      expect(spoken).toEqual([]);
      await vi.advanceTimersByTimeAsync(200);
      expect(spoken).toEqual([long]);
    } finally {
      vi.useRealTimers();
    }
  });

  describe("a line made in parts", () => {
    // Three sentences of 120 characters: two parts of at most 300.
    const sentence = `${"Word ".repeat(23)}words.`;
    const long = [sentence, sentence, sentence].join(" ");

    function started() {
      const w = new FakeWorker();
      const a = fakeAudio();
      const b = fakeBasic();
      const v = new VoiceEngine({ ...deps(w, a.audio, b.basic), naturalWaitMs: 5000 });
      v.load();
      w.emit({ type: "ready" });
      return { w, a, b, v };
    }

    it("starts as soon as its first part arrives, and plays the parts in order", async () => {
      const { w, a, b, v } = started();
      const waiting: boolean[] = [];
      v.on("waiting", (on) => waiting.push(on));
      const done = v.speak(long);
      const id = w.lastGenerate().id;
      w.emit({ type: "audio", id, samples: new Float32Array(5), sampleRate: 24000, part: { from: 0, to: 1, of: 2 } });
      await vi.waitFor(() => expect(a.played).toEqual([5]));
      expect(waiting).toEqual([true, false]);
      // The next part arrives while the first is playing, and follows it.
      w.emit({ type: "audio", id, samples: new Float32Array(7), sampleRate: 24000, part: { from: 1, to: 2, of: 2 } });
      a.finish();
      await vi.waitFor(() => expect(a.played).toEqual([5, 7]));
      a.finish();
      await done;
      expect(b.spoken).toEqual([]);
    });

    it("waits for a part that isn't ready when the one before ends", async () => {
      const { w, a, v } = started();
      const done = v.speak(long);
      const id = w.lastGenerate().id;
      w.emit({ type: "audio", id, samples: new Float32Array(5), sampleRate: 24000, part: { from: 0, to: 1, of: 2 } });
      await vi.waitFor(() => expect(a.played).toEqual([5]));
      a.finish();
      await new Promise((r) => setTimeout(r, 10));
      expect(a.played).toEqual([5]);
      w.emit({ type: "audio", id, samples: new Float32Array(7), sampleRate: 24000, part: { from: 1, to: 2, of: 2 } });
      await vi.waitFor(() => expect(a.played).toEqual([5, 7]));
      a.finish();
      await done;
    });

    it("says the rest in the device voice when the rest can't be made, and says so", async () => {
      const { w, a, b, v } = started();
      const fellBack: string[] = [];
      v.on("fallback", (t) => fellBack.push(t));
      const done = v.speak(long);
      const id = w.lastGenerate().id;
      w.emit({ type: "audio", id, samples: new Float32Array(5), sampleRate: 24000, part: { from: 0, to: 1, of: 2 } });
      await vi.waitFor(() => expect(a.played).toEqual([5]));
      w.emit({ type: "error", id, message: "No backup voice" });
      a.finish();
      await done;
      // Only what wasn't said yet, not the whole line again.
      expect(b.spoken).toEqual([sentence]);
      expect(fellBack).toEqual([long]);
    });

    it("tells when the rest came from the backup voice", async () => {
      const { w, a, v } = started();
      const backup: string[] = [];
      v.on("backup", (t) => backup.push(t));
      const done = v.speak(long);
      const id = w.lastGenerate().id;
      w.emit({ type: "audio", id, samples: new Float32Array(5), sampleRate: 24000, part: { from: 0, to: 1, of: 2 } });
      await vi.waitFor(() => expect(a.played).toEqual([5]));
      w.emit({ type: "audio", id, samples: new Float32Array(9), sampleRate: 24000, backup: true, part: { from: 1, to: 2, of: 2 } });
      a.finish();
      await vi.waitFor(() => expect(a.played).toEqual([5, 9]));
      a.finish();
      await done;
      expect(backup).toEqual([long]);
    });

    it("plays all its parts from the cache when said again", async () => {
      const { w, a, v } = started();
      v.prepare(long);
      const id = w.lastGenerate().id;
      w.emit({ type: "audio", id, samples: new Float32Array(5), sampleRate: 24000, part: { from: 0, to: 1, of: 2 } });
      w.emit({ type: "audio", id, samples: new Float32Array(7), sampleRate: 24000, part: { from: 1, to: 2, of: 2 } });
      const done = v.speak(long);
      await vi.waitFor(() => expect(a.played).toEqual([5]));
      a.finish();
      await vi.waitFor(() => expect(a.played).toEqual([5, 7]));
      a.finish();
      await done;
      expect(w.sent.filter((m) => m.type === "generate")).toHaveLength(1);
    });

    it("stops between parts when you press Stop", async () => {
      const { w, a, v } = started();
      const done = v.speak(long);
      const id = w.lastGenerate().id;
      w.emit({ type: "audio", id, samples: new Float32Array(5), sampleRate: 24000, part: { from: 0, to: 1, of: 2 } });
      w.emit({ type: "audio", id, samples: new Float32Array(7), sampleRate: 24000, part: { from: 1, to: 2, of: 2 } });
      await vi.waitFor(() => expect(a.played).toEqual([5]));
      v.stop();
      await done;
      expect(a.played).toEqual([5]);
    });
  });

  it("waits for the chosen voice instead of using the device voice, and says it is waiting", async () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), naturalWaitMs: 5000 });
    const waiting: boolean[] = [];
    v.on("waiting", (on) => waiting.push(on));
    v.load();
    w.emit({ type: "ready" });
    const done = v.speak("Take your time");
    await new Promise((r) => setTimeout(r, 120));
    expect(basic.speak).not.toHaveBeenCalled();
    expect(waiting).toEqual([true]);
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(6), sampleRate: 24000 });
    await vi.waitFor(() => expect(a.played).toEqual([6]));
    expect(waiting).toEqual([true, false]);
    a.finish();
    await done;
    expect(basic.speak).not.toHaveBeenCalled();
  });

  it("doesn't say it is waiting when the clip is already made", async () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine(deps(w, a.audio, basic));
    const waiting: boolean[] = [];
    v.on("waiting", (on) => waiting.push(on));
    v.load();
    w.emit({ type: "ready" });
    v.prepareReply("Ready");
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(3), sampleRate: 24000 });
    const done = v.speak("Ready");
    await vi.waitFor(() => expect(a.played).toEqual([3]));
    a.finish();
    await done;
    expect(waiting).toEqual([]);
  });

  it("makes one clip at a time, and a line being said goes ahead of replies still waiting", async () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), naturalWaitMs: 5000 });
    v.load();
    w.emit({ type: "ready" });
    const texts = () => w.sent.flatMap((m) => (m.type === "generate" ? [m.text] : []));
    v.prepareReplies(["A", "B", "C"]);
    v.prepareReply("B");
    v.prepareReply("C");
    expect(texts()).toEqual(["A"]);
    const done = v.speak("Typed");
    expect(texts()).toEqual(["A"]);
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(1), sampleRate: 24000 });
    expect(texts()).toEqual(["A", "Typed"]);
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(2), sampleRate: 24000 });
    await vi.waitFor(() => expect(a.played).toEqual([2]));
    expect(texts()).toEqual(["A", "Typed", "B"]);
    a.finish();
    await done;
  });

  it("a tapped reply that is waiting its turn moves to the front", () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), naturalWaitMs: 5000 });
    v.load();
    w.emit({ type: "ready" });
    const texts = () => w.sent.flatMap((m) => (m.type === "generate" ? [m.text] : []));
    v.prepareReplies(["A", "B", "C"]);
    v.prepareReply("B");
    v.prepareReply("C");
    void v.speak("C");
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(1), sampleRate: 24000 });
    expect(texts()).toEqual(["A", "C"]);
  });

  it("pre-generates only reply 1 when three replies arrive", () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), parallel: 3 });
    v.load();
    w.emit({ type: "ready" });
    v.prepareReplies(["Large, please.", "Medium, please.", "Small, please."]);
    const texts = () => w.sent.flatMap((m) => (m.type === "generate" ? [m.text] : []));
    expect(texts()).toEqual(["Large, please."]);
    // The same replies again (the screen re-renders) change nothing.
    v.prepareReplies(["Large, please.", "Medium, please.", "Small, please."]);
    expect(texts()).toEqual(["Large, please."]);
  });

  it("hover or focus on reply 2 prefetches it, once, and not before the natural voice is ready", () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), parallel: 3 });
    const texts = () => w.sent.flatMap((m) => (m.type === "generate" ? [m.text] : []));
    v.load();
    v.prepareReply("Medium, please.");
    expect(texts()).toEqual([]);
    w.emit({ type: "ready" });
    v.prepareReplies(["Large, please.", "Medium, please.", "Small, please."]);
    v.prepareReply("Medium, please.");
    v.prepareReply(" Medium, please. ");
    expect(texts()).toEqual(["Large, please.", "Medium, please."]);
    // Tapping it afterwards plays the prefetched clip: nothing more is asked for.
    const done = v.speak("Medium, please.");
    w.emit({ type: "audio", id: w.sent.filter((m) => m.type === "generate")[1].id, samples: new Float32Array(4), sampleRate: 24000 });
    expect(texts()).toEqual(["Large, please.", "Medium, please."]);
    v.stop();
    return done;
  });

  it("keeps a prefetched reply when the same replies come again, and drops it when they go", () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine(deps(w, a.audio, basic));
    v.load();
    w.emit({ type: "ready" });
    const texts = () => w.sent.flatMap((m) => (m.type === "generate" ? [m.text] : []));
    v.prepareReplies(["A", "B"]);
    v.prepareReply("B");
    v.prepareReplies(["A", "B"]);
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(1), sampleRate: 24000 });
    expect(texts()).toEqual(["A", "B"]);
    // Gone from the screen before its turn: never made.
    const w2 = new FakeWorker();
    const v2 = new VoiceEngine(deps(w2, a.audio, basic));
    v2.load();
    w2.emit({ type: "ready" });
    v2.prepareReplies(["A", "B"]);
    v2.prepareReply("B");
    v2.prepareReplies(["C"]);
    w2.emit({ type: "audio", id: w2.lastGenerate().id, samples: new Float32Array(1), sampleRate: 24000 });
    expect(w2.sent.flatMap((m) => (m.type === "generate" ? [m.text] : []))).toEqual(["A", "C"]);
  });

  it("new replies drop the old ones not made yet", () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine(deps(w, a.audio, basic));
    v.load();
    w.emit({ type: "ready" });
    const texts = () => w.sent.flatMap((m) => (m.type === "generate" ? [m.text] : []));
    v.prepareReplies(["A", "B"]);
    v.prepareReply("B");
    v.prepareReplies(["C", "A"]);
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(1), sampleRate: 24000 });
    expect(texts()).toEqual(["A", "C"]);
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(1), sampleRate: 24000 });
    expect(texts()).toEqual(["A", "C"]);
  });

  it("speaking again stops the previous utterance", async () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine(deps(w, a.audio, basic));
    v.load();
    w.emit({ type: "ready" });
    const events: string[] = [];
    v.on("start", (t) => events.push(`start:${t}`));
    v.on("end", (t) => events.push(`end:${t}`));
    v.prepare("One");
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(5), sampleRate: 24000 });
    v.prepare("Two");
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(7), sampleRate: 24000 });
    const first = v.speak("One");
    await vi.waitFor(() => expect(a.played).toEqual([5]));
    const second = v.speak("Two");
    await first;
    await vi.waitFor(() => expect(a.played).toEqual([5, 7]));
    a.finish();
    await second;
    expect(events).toEqual(["start:One", "end:One", "start:Two", "end:Two"]);
    expect(v.current).toBeNull();
  });

  it("stop ends the current utterance once", async () => {
    const { audio } = fakeAudio();
    const basic: BasicSpeech = { speak: () => new Promise(() => {}), stop: vi.fn() };
    const v = new VoiceEngine(deps(null, audio, basic));
    v.load();
    const ends: string[] = [];
    v.on("end", (t) => ends.push(t));
    void v.speak("Hello");
    v.stop();
    v.stop();
    expect(ends).toEqual(["Hello"]);
    expect(basic.stop).toHaveBeenCalled();
  });

  it("reports load progress", () => {
    const w = new FakeWorker();
    const { audio } = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine(deps(w, audio, basic));
    const progress: number[] = [];
    v.on("progress", (p) => progress.push(p));
    w.emit({ type: "progress", value: 42 });
    expect(progress).toEqual([42]);
  });

  it("keeps up to `parallel` lines in progress, the line being said first, and marks it urgent", () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), naturalWaitMs: 5000, parallel: 3 });
    v.load();
    w.emit({ type: "ready" });
    const gens = () => w.sent.filter((m): m is Extract<VoiceWorkerRequest, { type: "generate" }> => m.type === "generate");
    hover(v, ["A", "B", "C", "D"]);
    expect(gens().map((g) => g.text)).toEqual(["A", "B", "C"]);
    expect(gens().every((g) => !g.urgent)).toBe(true);
    void v.speak("Typed");
    expect(gens().map((g) => g.text)).toEqual(["A", "B", "C", "Typed"]);
    expect(gens().at(-1)).toMatchObject({ text: "Typed", urgent: true });
    // Prepared replies still wait for a free slot.
    w.emit({ type: "audio", id: gens()[0].id, samples: new Float32Array(1), sampleRate: 24000 });
    expect(gens().map((g) => g.text)).toEqual(["A", "B", "C", "Typed"]);
    w.emit({ type: "audio", id: gens()[1].id, samples: new Float32Array(1), sampleRate: 24000 });
    expect(gens().map((g) => g.text)).toEqual(["A", "B", "C", "Typed", "D"]);
  });

  it("a line being said goes out at once even when the worker is holding prepared replies", () => {
    // Like the router while Chatterbox wakes: prepared lines are held, never answered.
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), naturalWaitMs: 5000, parallel: 3 });
    v.load();
    w.emit({ type: "ready" });
    const gens = () => w.sent.filter((m): m is Extract<VoiceWorkerRequest, { type: "generate" }> => m.type === "generate");
    hover(v, ["A", "B", "C"]);
    expect(gens().map((g) => [g.text, g.urgent])).toEqual([["A", false], ["B", false], ["C", false]]);
    void v.speak("Typed");
    expect(gens().at(-1)).toMatchObject({ text: "Typed", urgent: true });
    v.prepareReplies(["D"]);
    expect(gens()).toHaveLength(4);
  });

  it("marks a tapped reply urgent even when it is already first in the queue, and keeps it", () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), naturalWaitMs: 5000, parallel: 3 });
    v.load();
    w.emit({ type: "ready" });
    const gens = () => w.sent.filter((m): m is Extract<VoiceWorkerRequest, { type: "generate" }> => m.type === "generate");
    hover(v, ["A", "B", "C", "D"]);
    expect(gens().map((g) => g.text)).toEqual(["A", "B", "C"]);
    void v.speak("D");
    // Sent at once, before any line settles: after idle a busy line can take a whole cold start.
    expect(gens().map((g) => g.text)).toEqual(["A", "B", "C", "D"]);
    expect(gens().at(-1)).toMatchObject({ text: "D", urgent: true });
    v.prepareReplies(["X", "Y"]);
    w.emit({ type: "audio", id: gens()[0].id, samples: new Float32Array(1), sampleRate: 24000 });
    expect(gens().filter((g) => g.text === "D")).toHaveLength(1);
  });

  it("tells the worker once when a reply it is already making becomes the line being said", async () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), naturalWaitMs: 5000, parallel: 3 });
    v.load();
    w.emit({ type: "ready" });
    const gens = () => w.sent.filter((m): m is Extract<VoiceWorkerRequest, { type: "generate" }> => m.type === "generate");
    const urgents = () => w.sent.filter((m) => m.type === "urgent");
    hover(v, ["A", "B", "C", "D"]);
    const b = gens().find((g) => g.text === "B")!;
    void v.speak("B");
    void v.speak("B");
    expect(urgents()).toEqual([{ type: "urgent", id: b.id }]);
    // Still in the engine's queue: it moves to the front and goes out urgent, no extra message.
    void v.speak("D");
    w.emit({ type: "audio", id: gens()[0].id, samples: new Float32Array(1), sampleRate: 24000 });
    expect(gens().at(-1)).toMatchObject({ text: "D", urgent: true });
    // Already answered: nothing to tell.
    void v.speak("A");
    await vi.waitFor(() => expect(a.played).toEqual([1]));
    expect(urgents()).toHaveLength(1);
  });

  it("says when a reply came from the backup voice, but not while the backup is the only voice", async () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), naturalWaitMs: 5000 });
    const backups: string[] = [];
    v.on("backup", (t) => backups.push(t));
    v.load();
    w.emit({ type: "ready" });
    const first = v.speak("One");
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(1), sampleRate: 24000, backup: true });
    await vi.waitFor(() => expect(a.played).toEqual([1]));
    a.finish();
    await first;
    expect(backups).toEqual(["One"]);
    w.emit({ type: "source", source: "down" });
    const second = v.speak("Two");
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(1), sampleRate: 24000, backup: true });
    await vi.waitFor(() => expect(a.played).toEqual([1, 1]));
    a.finish();
    await second;
    expect(backups).toEqual(["One"]);
  });

  it("reports the source, and once Chatterbox is awake remakes replies that came from the backup", () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), parallel: 3 });
    const sources: string[] = [];
    v.on("source", (s) => sources.push(s));
    expect(v.source).toBe("waking");
    v.load();
    w.emit({ type: "ready" });
    hover(v, ["A", "B"]);
    const [a1, b1] = w.sent.filter((m) => m.type === "generate") as Extract<VoiceWorkerRequest, { type: "generate" }>[];
    w.emit({ type: "audio", id: a1.id, samples: new Float32Array(1), sampleRate: 24000, backup: true });
    w.emit({ type: "audio", id: b1.id, samples: new Float32Array(1), sampleRate: 24000 });
    w.emit({ type: "source", source: "awake" });
    expect(sources).toEqual(["awake"]);
    expect(v.source).toBe("awake");
    const texts = w.sent.flatMap((m) => (m.type === "generate" ? [m.text] : []));
    expect(texts).toEqual(["A", "B", "A"]);
  });
});

describe("the clip cache", () => {
  function natural(over: { voice?: () => string; speed?: () => number; parallel?: number } = {}) {
    const worker = new FakeWorker();
    const a = fakeAudio();
    const b = fakeBasic();
    const engine = new VoiceEngine({ ...deps(worker, a.audio, b.basic), naturalWaitMs: 5000, ...over });
    engine.load();
    worker.emit({ type: "ready" });
    const generated = () => worker.sent.filter((m): m is Extract<VoiceWorkerRequest, { type: "generate" }> => m.type === "generate");
    const answer = () => worker.emit({ type: "audio", id: worker.lastGenerate().id, samples: new Float32Array(3), sampleRate: 24000 });
    return { engine, worker, audio: a, generated, answer };
  }

  it("same voice+speed+text returns the cached clip; concurrent calls share one request", async () => {
    const t = natural();
    // Three calls before the clip arrives (a hover, the first-reply preparation, a tap): one request.
    t.engine.prepareReply("Large, please.");
    t.engine.prepareReplies(["Large, please."]);
    const said = t.engine.speak("Large, please.");
    expect(t.generated()).toHaveLength(1);
    t.answer();
    await vi.waitFor(() => expect(t.audio.played).toEqual([3]));
    t.audio.finish();
    await said;
    // And once it is made, saying it again asks for nothing.
    const again = t.engine.speak("Large, please.");
    await vi.waitFor(() => expect(t.audio.played).toEqual([3, 3]));
    t.audio.finish();
    await again;
    expect(t.generated()).toHaveLength(1);
  });

  it("a different voice, speed or text is a different clip", () => {
    let voice = "f_us_bright";
    let speed = 1;
    const t = natural({ voice: () => voice, speed: () => speed, parallel: 4 });
    t.engine.prepareReply("Hi");
    t.engine.prepareReply("Hi there");
    voice = "m_us_deep";
    t.engine.prepareReply("Hi");
    speed = 0.85;
    t.engine.prepareReply("Hi");
    expect(t.generated().map((g) => [g.voice, g.speed, g.text])).toEqual([
      ["f_us_bright", 1, "Hi"],
      ["f_us_bright", 1, "Hi there"],
      ["m_us_deep", 1, "Hi"],
      ["m_us_deep", 0.85, "Hi"],
    ]);
  });

  it("evicts the least recently used after 50", () => {
    const t = natural();
    for (let i = 0; i < 50; i++) {
      t.engine.prepareReply(`Line ${i}`);
      t.answer();
    }
    expect(t.generated()).toHaveLength(50);
    // Line 0 is used again, so it is no longer the oldest: line 1 is.
    t.engine.prepareReply("Line 0");
    expect(t.generated()).toHaveLength(50);
    t.engine.prepareReply("Line 50");
    t.answer();
    expect(t.generated()).toHaveLength(51);
    t.engine.prepareReply("Line 0");
    expect(t.generated()).toHaveLength(51);
    t.engine.prepareReply("Line 1");
    expect(t.generated().at(-1)?.text).toBe("Line 1");
    expect(t.generated()).toHaveLength(52);
  });
});

describe("voices", () => {
  function natural(overrides: { voice?: () => string; speed?: () => number } = {}) {
    const worker = new FakeWorker();
    const a = fakeAudio();
    const b = fakeBasic();
    const engine = new VoiceEngine({ ...deps(worker, a.audio, b.basic), ...overrides });
    engine.load();
    worker.emit({ type: "ready" });
    const generated = () =>
      worker.sent.filter((m): m is Extract<VoiceWorkerRequest, { type: "generate" }> => m.type === "generate");
    return { engine, worker, audio: a, basic: b.basic, generated };
  }

  it("asks the worker for the current voice, and for a new one after a change", () => {
    let voice = "af_heart";
    const { engine, worker, generated } = natural({ voice: () => voice });
    void engine.speak("Hello");
    voice = "am_michael";
    void engine.speak("Hello");
    worker.emit({ type: "audio", id: generated()[0].id, samples: new Float32Array(1), sampleRate: 24000 });
    expect(generated().map((m) => m.voice)).toEqual(["af_heart", "am_michael"]);
  });

  it("plays a sample in another voice without changing the current one", () => {
    const { engine, worker, generated } = natural({ voice: () => "af_heart", speed: () => 1 });
    void engine.sample("Hi, I'm Tom.", { voice: "am_michael", speed: 1.15 });
    void engine.speak("Next reply");
    worker.emit({ type: "audio", id: generated()[0].id, samples: new Float32Array(1), sampleRate: 24000 });
    expect(generated().map((m) => [m.voice, m.speed])).toEqual([
      ["am_michael", 1.15],
      ["af_heart", 1],
    ]);
  });

  it("uses the sample's speed with the device voice", async () => {
    const { audio } = fakeAudio();
    const { basic, calls } = fakeBasic();
    const engine = new VoiceEngine(deps(null, audio, basic));
    engine.load();
    await engine.sample("Hi", { voice: "am_michael", speed: 0.85 });
    expect(calls.at(-1)).toEqual(["Hi", 0.85]);
  });

  it("a sample stops the reply that is speaking, and the next reply uses the current voice", async () => {
    const { engine, worker, audio, generated } = natural({ voice: () => "af_heart", speed: () => 1 });
    const ends: string[] = [];
    engine.on("end", (t) => ends.push(t));
    const reply = engine.speak("A reply");
    worker.emit({ type: "audio", id: generated()[0].id, samples: new Float32Array(5), sampleRate: 24000 });
    await vi.waitFor(() => expect(audio.played).toEqual([5]));
    void engine.sample("Hi, I'm Tom.", { voice: "am_michael", speed: 1.15 });
    await reply;
    expect(audio.audio.stop).toHaveBeenCalled();
    expect(ends).toEqual(["A reply"]);
    void engine.speak("Next reply");
    worker.emit({ type: "audio", id: generated()[1].id, samples: new Float32Array(1), sampleRate: 24000 });
    expect(generated().map((m) => [m.voice, m.speed])).toEqual([
      ["af_heart", 1],
      ["am_michael", 1.15],
      ["af_heart", 1],
    ]);
  });

  it("a sample waits past the reply wait for its clip, plays it, and is not a reply", async () => {
    const { engine, worker, audio, basic, generated } = natural();
    const events: string[] = [];
    engine.on("start", (t) => events.push(`start:${t}`));
    engine.on("end", (t) => events.push(`end:${t}`));
    engine.on("sampleStart", () => events.push("sampleStart"));
    engine.on("sampleEnd", () => events.push("sampleEnd"));
    const done = engine.sample("Hi, I'm Tom.", { voice: "am_michael", speed: 1 });
    // Well past naturalWaitMs (50 ms here): a reply would have used the device voice by now.
    await new Promise((r) => setTimeout(r, 150));
    expect(basic.speak).not.toHaveBeenCalled();
    worker.emit({ type: "audio", id: generated()[0].id, samples: new Float32Array(9), sampleRate: 24000 });
    await vi.waitFor(() => expect(audio.played).toEqual([9]));
    expect(engine.current).toBeNull();
    audio.finish();
    await done;
    expect(basic.speak).not.toHaveBeenCalled();
    expect(events).toEqual(["sampleStart", "sampleEnd"]);
  });

  it("a sample uses the device voice in basic mode, still without reply events", async () => {
    const { audio } = fakeAudio();
    const { basic, calls } = fakeBasic();
    const engine = new VoiceEngine(deps(null, audio, basic));
    engine.load();
    const events: string[] = [];
    engine.on("start", (t) => events.push(`start:${t}`));
    engine.on("end", (t) => events.push(`end:${t}`));
    await engine.sample("Hi", { voice: "am_michael", speed: 1.15 });
    expect(calls).toEqual([["Hi", 1.15]]);
    expect(events).toEqual([]);
  });

  it("a sample uses the device voice when its clip fails", async () => {
    const { engine, worker, basic, generated } = natural();
    const done = engine.sample("Hi", { voice: "am_michael", speed: 1 });
    worker.emit({ type: "error", id: generated()[0].id, message: "no voice file" });
    await done;
    expect(basic.speak).toHaveBeenCalledWith("Hi", 1);
  });

  it("speaking while a sample is being prepared cancels the sample", async () => {
    const { engine, worker, audio, generated } = natural();
    const ends: string[] = [];
    engine.on("sampleEnd", () => ends.push("sample"));
    const sample = engine.sample("Hi, I'm Tom.", { voice: "am_michael", speed: 1 });
    const reply = engine.speak("A reply");
    expect(ends).toEqual(["sample"]);
    // The sample's clip arrives late and is not played over the reply.
    worker.emit({ type: "audio", id: generated()[0].id, samples: new Float32Array(9), sampleRate: 24000 });
    worker.emit({ type: "audio", id: generated()[1].id, samples: new Float32Array(4), sampleRate: 24000 });
    await vi.waitFor(() => expect(audio.played).toEqual([4]));
    await sample;
    expect(audio.played).toEqual([4]);
    audio.finish();
    await reply;
  });
});

describe("VoiceEngine audioStart", () => {
  it("fires when the device voice begins, not when the line is asked for", async () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const order: string[] = [];
    const basic: BasicSpeech = { speak: vi.fn(async () => void order.push("device voice")), stop: vi.fn() };
    const v = new VoiceEngine(deps(w, a.audio, basic));
    v.on("start", () => order.push("start"));
    v.on("audioStart", () => order.push("audioStart"));
    v.load();
    await v.speak("Hello");
    expect(order).toEqual(["start", "audioStart", "device voice"]);
  });

  it("fires when the chosen voice's first clip plays, once for a line", async () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine(deps(w, a.audio, basic));
    const started: string[] = [];
    v.on("audioStart", (t) => started.push(t));
    v.load();
    w.emit({ type: "ready" });
    v.prepareReply("Large, please.");
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(10), sampleRate: 24000 });
    const done = v.speak("Large, please.");
    await vi.waitFor(() => expect(a.played).toEqual([10]));
    expect(started).toEqual(["Large, please."]);
    a.finish();
    await done;
    expect(started).toEqual(["Large, please."]);
  });

  it("does not fire for a voice sample or a line that was stopped before it began", async () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), naturalWaitMs: 50 });
    const started: string[] = [];
    v.on("audioStart", (t) => started.push(t));
    v.load();
    w.emit({ type: "ready" });
    const waiting = v.speak("Not ready");
    v.stop();
    await waiting;
    void v.sample("Sample", { voice: "af_heart", speed: 1 });
    v.stop();
    expect(started).toEqual([]);
  });
});

describe("VoiceEngine engine choice", () => {
  it("tells the worker which engine, before it loads, and does not use it for the device voice", async () => {
    const w = new FakeWorker();
    const { audio } = fakeAudio();
    const { basic, spoken } = fakeBasic();
    const v = new VoiceEngine(deps(w, audio, basic));
    v.setEngine("device");
    v.load();
    expect(w.sent).toEqual([{ type: "engine", engine: "device" }, { type: "load" }]);
    expect(v.mode).toBe("basic");
    // A late "ready" from the worker doesn't turn the natural voice back on.
    w.emit({ type: "ready" });
    expect(v.mode).toBe("basic");
    await v.speak("Hello");
    expect(spoken).toEqual(["Hello"]);
    expect(w.lastGenerate()).toBeUndefined();
  });

  it("the default engine sends nothing extra", () => {
    const w = new FakeWorker();
    const { audio } = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine(deps(w, audio, basic));
    v.load();
    v.setEngine("server");
    expect(w.sent).toEqual([{ type: "load" }]);
  });

  it("switching engine waits for the new one and drops the old one's clips", async () => {
    const w = new FakeWorker();
    const { audio } = fakeAudio();
    const { basic, spoken } = fakeBasic();
    const v = new VoiceEngine(deps(w, audio, basic));
    v.load();
    w.emit({ type: "ready" });
    expect(v.mode).toBe("natural");
    v.setEngine("on-device-ai");
    expect(w.sent.at(-1)).toEqual({ type: "engine", engine: "on-device-ai" });
    expect(v.mode).toBe("loading");
    await v.speak("While it downloads");
    expect(spoken).toEqual(["While it downloads"]);
    w.emit({ type: "ready" });
    expect(v.mode).toBe("natural");
    v.setEngine("device");
    expect(v.mode).toBe("basic");
  });

  it("makes no clip on its own while the data saver is on, but still prepares a card that is hovered", () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    let saver = true;
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), autoPrepare: () => !saver, parallel: 3 });
    v.load();
    w.emit({ type: "ready" });
    const texts = () => w.sent.flatMap((m) => (m.type === "generate" ? [m.text] : []));
    v.prepareReplies(["A", "B"]);
    expect(texts()).toEqual([]);
    v.prepareReply("B");
    expect(texts()).toEqual(["B"]);
    saver = false;
    v.prepareReplies(["A", "B"]);
    expect(texts()).toEqual(["B", "A"]);
  });

  it("with the voice server not woken yet, the top reply is prepared once, as soon as the voice is ready", () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic } = fakeBasic();
    const v = new VoiceEngine(deps(w, a.audio, basic));
    v.load();
    v.prepareReplies(["A", "B", "C"]);
    expect(w.sent.some((m) => m.type === "generate")).toBe(false);
    w.emit({ type: "ready" });
    w.emit({ type: "source", source: "awake" });
    const generated = w.sent.flatMap((m) => (m.type === "generate" ? [m.text] : []));
    expect(generated).toEqual(["A"]);
  });

  it("asks how long to wait each time when the wait is a function", async () => {
    const w = new FakeWorker();
    const a = fakeAudio();
    const { basic, spoken } = fakeBasic();
    let wait = 30;
    const v = new VoiceEngine({ ...deps(w, a.audio, basic), naturalWaitMs: () => wait, parallel: 3 });
    v.load();
    w.emit({ type: "ready" });
    const first = v.speak("Late one");
    await first;
    // 30 ms with no clip: the device voice said it.
    expect(spoken).toEqual(["Late one"]);
    wait = 5000;
    const second = v.speak("On time");
    w.emit({ type: "audio", id: w.lastGenerate().id, samples: new Float32Array(2), sampleRate: 24000 });
    await vi.waitFor(() => expect(a.played).toEqual([2]));
    a.finish();
    await second;
    expect(spoken).toEqual(["Late one"]);
  });
});

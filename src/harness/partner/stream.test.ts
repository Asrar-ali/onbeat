// @vitest-environment node
import { describe, expect, it } from "vitest";
import { memoryRoomStore, ROOM_TTL_MS } from "./room";
import { eventStream } from "./stream";

interface Frame {
  id?: string;
  data?: { t: string; text?: string; at: number };
  comment?: string;
}

/** Reads a stream to its end (or until `stopAfter` data frames), parsing the event-stream text. */
async function frames(stream: ReadableStream<Uint8Array>, stopAfter = Infinity): Promise<Frame[]> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const out: Frame[] = [];
  let dataFrames = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let at: number;
      while ((at = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        const frame: Frame = {};
        for (const line of block.split("\n")) {
          if (line.startsWith("id: ")) frame.id = line.slice(4);
          else if (line.startsWith("data: ")) frame.data = JSON.parse(line.slice(6));
          else if (line.startsWith(":")) frame.comment = line.slice(1).trim();
        }
        out.push(frame);
        if (frame.data && ++dataFrames >= stopAfter) return out;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return out;
}

const texts = (fs: Frame[]) => fs.filter((f) => f.data).map((f) => `${f.data!.t}:${f.data!.text ?? ""}`);

describe("eventStream", () => {
  it("sends captions and spoken lines to the partner in the order they were published, as they arrive", async () => {
    const store = memoryRoomStore();
    const { code } = (await store.create())!;
    const stream = eventStream(store, code, { side: "partner", maxMs: 10_000 });
    const reading = frames(stream, 4);
    await store.append(code, { t: "caption", text: "Where does it hurt" });
    await new Promise((r) => setTimeout(r, 30));
    await store.append(code, { t: "spoken", text: "My left knee." });
    await new Promise((r) => setTimeout(r, 30));
    await store.append(code, { t: "typing" });
    await store.append(code, { t: "spoken", text: "Since Tuesday." });
    expect(texts(await reading)).toEqual(["caption:Where does it hurt", "spoken:My left knee.", "typing:", "spoken:Since Tuesday."]);
  });

  it("gives each event its number as the SSE id, and carries on from Last-Event-ID", async () => {
    const store = memoryRoomStore();
    const { code } = (await store.create())!;
    const first = (await store.append(code, { t: "spoken", text: "one" }))!;
    await store.append(code, { t: "spoken", text: "two" });
    await store.append(code, { t: "spoken", text: "three" });
    const all = await frames(eventStream(store, code, { side: "partner", maxMs: 150, pingMs: 50 }));
    expect(all.filter((f) => f.id).map((f) => Number(f.id))).toEqual([first.seq, first.seq + 1, first.seq + 2]);
    const rest = await frames(eventStream(store, code, { side: "partner", after: first.seq, maxMs: 150, pingMs: 50 }));
    expect(texts(rest)).toEqual(["spoken:two", "spoken:three"]);
  });

  it("a partner who joins late gets what was published since the room was made, the newest caption only", async () => {
    const store = memoryRoomStore();
    const { code } = (await store.create())!;
    await store.append(code, { t: "caption", text: "old" });
    await store.append(code, { t: "spoken", text: "Hello" });
    await store.append(code, { t: "caption", text: "newest" });
    expect(texts(await frames(eventStream(store, code, { side: "partner", maxMs: 150, pingMs: 50 })))).toEqual(["spoken:Hello", "caption:newest"]);
  });

  it("does not show the partner what they typed themselves; the host gets only that, and the end", async () => {
    const store = memoryRoomStore();
    const { code } = (await store.create())!;
    await store.append(code, { t: "spoken", text: "Hi" });
    await store.append(code, { t: "from_partner", text: "Take a deep breath" });
    await store.append(code, { t: "paused", text: "on" });
    expect(texts(await frames(eventStream(store, code, { side: "partner", maxMs: 150, pingMs: 50 })))).toEqual(["spoken:Hi", "paused:on"]);
    expect(texts(await frames(eventStream(store, code, { side: "host", maxMs: 150, pingMs: 50 })))).toEqual(["from_partner:Take a deep breath"]);
  });

  it("ending the room sends ended and closes the stream", async () => {
    const store = memoryRoomStore();
    const { code } = (await store.create())!;
    const reading = frames(eventStream(store, code, { side: "partner", maxMs: 10_000 }));
    setTimeout(() => void store.end(code), 30);
    expect(texts(await reading)).toEqual(["ended:"]);
  });

  it("an expired room shows ended, and never replays what was said in it", async () => {
    let t = 0;
    const store = memoryRoomStore({ now: () => t });
    const { code } = (await store.create())!;
    await store.append(code, { t: "spoken", text: "Before" });
    t = ROOM_TTL_MS;
    expect(texts(await frames(eventStream(store, code, { side: "partner", maxMs: 5000 })))).toEqual(["ended:"]);
  });

  it("an ended room shows ended and nothing of what was said in it, to either side", async () => {
    const store = memoryRoomStore();
    const { code } = (await store.create())!;
    await store.append(code, { t: "spoken", text: "Private" });
    await store.append(code, { t: "from_partner", text: "Also private" });
    await store.end(code);
    expect(texts(await frames(eventStream(store, code, { side: "partner", maxMs: 5000 })))).toEqual(["ended:"]);
    expect(texts(await frames(eventStream(store, code, { side: "host", maxMs: 5000 })))).toEqual(["ended:"]);
  });

  it("a room that is gone shows ended too", async () => {
    const store = memoryRoomStore();
    expect(texts(await frames(eventStream(store, "ABCDEF", { side: "partner", maxMs: 5000 })))).toEqual(["ended:"]);
  });

  it("closes after maxMs without ending, so the browser asks again with Last-Event-ID", async () => {
    const store = memoryRoomStore();
    const { code } = (await store.create())!;
    const started = Date.now();
    const out = await frames(eventStream(store, code, { side: "partner", maxMs: 150, pingMs: 50 }));
    expect(Date.now() - started).toBeLessThan(2000);
    expect(texts(out)).toEqual([]);
    expect(out.some((f) => f.comment === "ping")).toBe(true);
  });

  it("stops when the request is aborted", async () => {
    const store = memoryRoomStore();
    const { code } = (await store.create())!;
    const ac = new AbortController();
    const reading = frames(eventStream(store, code, { side: "partner", maxMs: 60_000, signal: ac.signal }));
    setTimeout(() => ac.abort(), 30);
    expect(texts(await reading)).toEqual([]);
  });
});

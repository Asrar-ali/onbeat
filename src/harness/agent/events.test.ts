// @vitest-environment node
import { describe, expect, it } from "vitest";
import { decodeEvent, encodeEvent, ndjsonStream, readEvents } from "./events";
import type { AgentEvent } from "./types";

const events: AgentEvent[] = [
  { t: "text", delta: "Hi\nthere ✓" },
  { t: "client_tool", id: "c1", tool: "notes.search", args: { query: "pain" } },
  { t: "stop", reason: "client_tool" },
];

async function* from<T>(xs: T[]) {
  yield* xs;
}

describe("NDJSON events", () => {
  it("writes one event per line and reads them back, however the bytes are split", async () => {
    const bytes = new Uint8Array(await new Response(ndjsonStream(from(events))).arrayBuffer());
    expect(new TextDecoder().decode(bytes).split("\n")).toHaveLength(4);
    // Cut the stream into 3-byte pieces, splitting lines and characters.
    const pieces = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < bytes.length; i += 3) c.enqueue(bytes.slice(i, i + 3));
        c.close();
      },
    });
    const back: AgentEvent[] = [];
    for await (const e of readEvents(pieces)) back.push(e);
    expect(back).toEqual(events);
  });

  it("skips lines that aren't events", () => {
    expect(decodeEvent("")).toBeNull();
    expect(decodeEvent("{oops")).toBeNull();
    expect(decodeEvent('{"t":"launch"}')).toBeNull();
    expect(decodeEvent(encodeEvent(events[2]))).toEqual(events[2]);
  });

  it("ends the turn when the reader cancels", async () => {
    let finished = false;
    async function* turn() {
      try {
        yield events[0];
        yield events[1];
      } finally {
        finished = true;
      }
    }
    const reader = ndjsonStream(turn()).getReader();
    await reader.read();
    await reader.cancel();
    expect(finished).toBe(true);
  });
});

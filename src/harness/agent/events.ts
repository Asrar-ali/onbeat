import type { AgentEvent } from "./types";

/** One event per line, as JSON. */
export function encodeEvent(e: AgentEvent): string {
  return `${JSON.stringify(e)}\n`;
}

/** The events as an NDJSON byte stream. Cancelling the stream ends the iterable (and so the turn). */
export function ndjsonStream(events: AsyncIterable<AgentEvent>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const it = events[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await it.next();
        if (done) controller.close();
        else controller.enqueue(encoder.encode(encodeEvent(value)));
      } catch (err) {
        controller.error(err);
      }
    },
    async cancel() {
      await it.return?.();
    },
  });
}

const KINDS = new Set(["text", "tool_call", "tool_result", "client_tool", "needs_approval", "receipt", "stop"]);

/** One line back into an event; null for a line that isn't one. */
export function decodeEvent(line: string): AgentEvent | null {
  if (!line.trim()) return null;
  try {
    const value = JSON.parse(line) as { t?: unknown };
    return value && typeof value === "object" && typeof value.t === "string" && KINDS.has(value.t) ? (value as AgentEvent) : null;
  } catch {
    return null;
  }
}

/** The events in an NDJSON body, as they arrive. Lines that aren't events are skipped. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AgentEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop()!;
      for (const line of lines) {
        const e = decodeEvent(line);
        if (e) yield e;
      }
      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}

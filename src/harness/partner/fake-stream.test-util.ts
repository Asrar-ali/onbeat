/**
 * A fetch that serves server-sent event streams you can push to, for tests. A GET asking for
 * text/event-stream gets the next queued status (if any were queued with `refuse`) or a stream held
 * open as a `Connection`; anything else goes to `onRequest`.
 */
export class Connection {
  readonly headers: Record<string, string>;
  private controller!: ReadableStreamDefaultController<Uint8Array>;
  readonly body: ReadableStream<Uint8Array>;
  closed = false;
  private encoder = new TextEncoder();

  constructor(
    readonly url: string,
    init: RequestInit | undefined,
  ) {
    this.headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    this.body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        this.controller = controller;
      },
    });
    init?.signal?.addEventListener("abort", () => this.close());
  }

  /** Sends one event the way the server does. */
  push(event: object, id?: string) {
    this.write(`${id === undefined ? "" : `id: ${id}\n`}data: ${JSON.stringify(event)}\n\n`);
  }

  write(text: string) {
    if (!this.closed) this.controller.enqueue(this.encoder.encode(text));
  }

  /** The server closes the stream. */
  close() {
    if (this.closed) return;
    this.closed = true;
    try {
      this.controller.close();
    } catch {
      // Already closed.
    }
  }
}

export function streamFetch(onRequest: (url: string, init?: RequestInit) => Response | Promise<Response> = () => new Response(null, { status: 204 })) {
  const connections: Connection[] = [];
  const refusals: number[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    if ((init?.method ?? "GET") === "GET" && String(headers.accept).includes("text/event-stream")) {
      const refused = refusals.shift();
      if (refused !== undefined) return Response.json({ error: "refused" }, { status: refused });
      const connection = new Connection(url, init);
      connections.push(connection);
      return new Response(connection.body, { status: 200, headers: { "content-type": "text/event-stream" } });
    }
    return onRequest(url, init);
  }) as typeof fetch;
  return {
    fetch: fetchImpl,
    connections,
    /** The next stream asked for is answered with this status instead. */
    refuse: (...statuses: number[]) => void refusals.push(...statuses),
    get last() {
      return connections.at(-1)!;
    },
  };
}

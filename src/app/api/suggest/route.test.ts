// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetLocalLoadedCache } from "@/lib/server/providers";
import { POST } from "./route";

const body = {
  mode: "replies",
  typed: "",
  partnerSaid: "What size?",
  contextLine: "It is Tuesday morning.",
  notes: [],
  examples: [],
  reactions: [],
  maxWords: 15,
};

let ip = 0;
function req(data: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost:3000/api/suggest", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3000", "x-forwarded-for": `10.0.0.${++ip}`, ...headers },
    body: typeof data === "string" ? data : JSON.stringify(data),
  });
}

function sseResponse(text: string): Response {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`));
        c.close();
      },
    }),
  );
}

function erroringSseResponse(text: string): Response {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`));
        // Simulate the upstream connection dropping mid-stream: no [DONE], just an error.
        // Delayed so the first chunk is actually read before the stream errors (erroring
        // resets the stream's internal queue, discarding any not-yet-read chunk).
        setTimeout(() => c.error(new Error("upstream dropped")), 20);
      },
    }),
  );
}

beforeEach(() => {
  // What the local server said about its model is remembered per process; each test starts without it.
  resetLocalLoadedCache();
  vi.stubEnv("GROQ_API_KEY", "test-groq");
  vi.stubEnv("CLOUDFLARE_API_TOKEN", "test-cloudflare");
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "acc");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/suggest", () => {
  it("streams model text with the provider header", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sseResponse('{"reply":"Large, please.","notes":[]}\n')));
    const res = await POST(req(body));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-onbeat-provider")).toBe("groq");
    expect(await res.text()).toBe('{"reply":"Large, please.","notes":[]}\n');
  });

  it("drops replies the claim check calls invented when CLAIM_CHECK is on", async () => {
    vi.stubEnv("CLAIM_CHECK", "on");
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const sent = JSON.parse(String(init?.body ?? "{}")) as { stream?: boolean; messages?: { content: string }[] };
      if (!sent.stream) {
        const verdict = sent.messages?.[1]?.content.includes('Reply: "I went to the park."') ? "invented" : "ok";
        return Response.json({ choices: [{ message: { content: verdict } }] });
      }
      return sseResponse('{"reply":"Large, please.","notes":[]}\n{"reply":"I went to the park.","notes":[]}\n');
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = await POST(req(body));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('{"reply":"Large, please.","notes":[]}\n');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("runs on the local model alone when LOCAL_LLM_URL is set and there are no cloud keys", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "");
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "");
    vi.stubEnv("LOCAL_LLM_URL", "http://127.0.0.1:11434/v1");
    vi.stubEnv("LOCAL_LLM_MODEL", "qwen2.5:7b");
    const fetchMock = vi.fn(async () => sseResponse('{"reply":"Tea, please.","notes":[]}\n'));
    vi.stubGlobal("fetch", fetchMock);
    const res = await POST(req(body));
    expect(res.status).toBe(200);
    expect(res.headers.get("x-onbeat-provider")).toBe("local");
    expect(await res.text()).toBe('{"reply":"Tea, please.","notes":[]}\n');
    // The first call asks the local server whether the model is loaded (cold-start budget); the second is the reply.
    expect(fetchMock.mock.calls.map((c) => String((c as unknown[])[0]))).toEqual(["http://127.0.0.1:11434/api/ps", "http://127.0.0.1:11434/v1/chat/completions"]);
  });

  it("checks claims on the local model too when CLAIM_CHECK is on", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("LOCAL_LLM_URL", "http://127.0.0.1:11434/v1");
    vi.stubEnv("LOCAL_LLM_MODEL", "qwen2.5:7b");
    vi.stubEnv("CLAIM_CHECK", "on");
    const urls: string[] = [];
    const fetchMock = vi.fn(async (url: unknown, init?: RequestInit) => {
      urls.push(String(url));
      const sent = JSON.parse(String(init?.body ?? "{}")) as { stream?: boolean; messages?: { content: string }[] };
      if (!sent.stream) return Response.json({ choices: [{ message: { content: sent.messages?.[1]?.content.includes("park") ? "invented" : "ok" } }] });
      return sseResponse('{"reply":"Tea, please.","notes":[]}\n{"reply":"I went to the park.","notes":[]}\n');
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = await POST(req(body));
    expect(await res.text()).toBe('{"reply":"Tea, please.","notes":[]}\n');
    // Everything stays on the local server: the loaded-model check, the reply and the two claim checks.
    expect(urls.every((u) => u.startsWith("http://127.0.0.1:11434/"))).toBe(true);
    expect(urls.filter((u) => u.endsWith("/chat/completions"))).toHaveLength(3);
  });

  it("prefers cloudflare when asked", async () => {
    const fetchMock = vi.fn(async () => sseResponse("x"));
    vi.stubGlobal("fetch", fetchMock);
    await POST(req({ ...body, preferProvider: "cloudflare" }));
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain("cloudflare");
  });

  it("accepts the recent conversation, at most 4 turns of 300 chars", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sseResponse("x")));
    const turn = { speaker: "partner", text: "Morning!" };
    expect((await POST(req({ ...body, history: [turn, { speaker: "user", text: "Morning, Sam." }] }))).status).toBe(200);
    expect((await POST(req({ ...body, history: [turn, turn, turn, turn, turn] }))).status).toBe(400);
    expect((await POST(req({ ...body, history: [{ speaker: "partner", text: "x".repeat(301) }] }))).status).toBe(400);
    expect((await POST(req({ ...body, history: [{ speaker: "narrator", text: "Hi" }] }))).status).toBe(400);
  });

  it("rejects invalid bodies and bad JSON", async () => {
    expect((await POST(req({ ...body, maxWords: 99 }))).status).toBe(400);
    expect((await POST(req("{nope"))).status).toBe(400);
  });

  it("rejects cross-origin requests", async () => {
    expect((await POST(req(body, { origin: "https://evil.example" }))).status).toBe(403);
  });

  it("rejects bodies over 16 KB", async () => {
    expect((await POST(req({ ...body, contextLine: "x".repeat(17_000) }))).status).toBe(413);
  });

  it("rate limits per IP", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sseResponse("x")));
    const headers = { "x-forwarded-for": "192.168.1.1" };
    let last = 200;
    for (let i = 0; i < 31; i++) last = (await POST(req(body, headers))).status;
    expect(last).toBe(429);
  });

  it("returns 503 when all providers fail", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 500 })));
    const res = await POST(req(body));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable", reason: "busy" });
  });

  it("surfaces a mid-stream provider error instead of silently ending the reply", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => erroringSseResponse("Large, please.")));
    const res = await POST(req(body));
    expect(res.status).toBe(200);
    await expect(res.text()).rejects.toThrow();
  });

  it("rejects a malformed Origin header instead of crashing", async () => {
    expect((await POST(req(body, { origin: "null" }))).status).toBe(403);
  });

  it("allows a same-origin Origin header", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sseResponse("x")));
    const res = await POST(req(body, { origin: "http://localhost:3000" }));
    expect(res.status).not.toBe(403);
  });

  // Near the end of the file: the route remembers the claim check's 429.
  it("passes replies unchecked while the claim check is rate limited", async () => {
    vi.stubEnv("CLAIM_CHECK", "on");
    const fetchMock = vi.fn(async (_url: unknown, init?: RequestInit) => {
      const sent = JSON.parse(String(init?.body ?? "{}")) as { stream?: boolean };
      if (!sent.stream) return new Response("{}", { status: 429, headers: { "retry-after": "60" } });
      return sseResponse('{"reply":"Large, please.","notes":[]}\n{"reply":"I went to the park.","notes":[]}\n');
    });
    vi.stubGlobal("fetch", fetchMock);
    const res = await POST(req(body));
    expect(await res.text()).toBe('{"reply":"Large, please.","notes":[]}\n{"reply":"I went to the park.","notes":[]}\n');
    // One stream and one check: the second reply wasn't checked.
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // Last in the file: the route remembers the retired model for 10 minutes.
  it("skips a provider whose model was decommissioned on later requests", async () => {
    const fetchMock = vi.fn(async (url: unknown) =>
      String(url).includes("groq")
        ? new Response('{"error":{"message":"The model has been decommissioned.","code":"model_decommissioned"}}', { status: 400 })
        : sseResponse("x"),
    );
    vi.stubGlobal("fetch", fetchMock);
    expect((await POST(req(body))).headers.get("x-onbeat-provider")).toBe("cloudflare");
    expect((await POST(req(body))).headers.get("x-onbeat-provider")).toBe("cloudflare");
    expect(fetchMock.mock.calls.filter(([u]) => String(u).includes("groq"))).toHaveLength(1);
  });
});

describe("POST /api/suggest in a situation pack", () => {
  /** The router notes each decision as one JSON line on stdout when ROUTER_LOG=1. */
  async function routed(data: unknown): Promise<{ status: number; tasks: string[] }> {
    vi.stubEnv("ROUTER_LOG", "1");
    const written: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => {
      written.push(String(chunk));
      return true;
    });
    vi.stubGlobal("fetch", vi.fn(async () => sseResponse('{"reply":"Large, please.","notes":[]}' + "\n")));
    try {
      const res = await POST(req(data));
      await res.text();
      return { status: res.status, tasks: written.flatMap((w) => [...w.matchAll(/"route":"([a-z.]+)"/g)].map((m) => m[1])) };
    } finally {
      spy.mockRestore();
    }
  }

  it("routes a pharmacy request as reply.careful", async () => {
    expect(await routed({ ...body, pack: "pharmacy" })).toEqual({ status: 200, tasks: ["reply.careful"] });
  });

  it("routes the other careful packs the same way, and the café and no pack as reply.fast", async () => {
    for (const pack of ["doctor", "physio", "front-desk"]) expect((await routed({ ...body, pack })).tasks, pack).toEqual(["reply.careful"]);
    expect((await routed({ ...body, pack: "cafe" })).tasks).toEqual(["reply.fast"]);
    expect((await routed(body)).tasks).toEqual(["reply.fast"]);
  });

  it("treats a pack it does not know as no pack", async () => {
    expect(await routed({ ...body, pack: "unknown-pack" })).toEqual({ status: 200, tasks: ["reply.fast"] });
  });

  it("puts the careful style in the prompt it sends", async () => {
    const fetchMock = vi.fn(async () => sseResponse('{"reply":"Large, please.","notes":[]}' + "\n"));
    vi.stubGlobal("fetch", fetchMock);
    await (await POST(req({ ...body, pack: "pharmacy" }))).text();
    const sent = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(JSON.stringify(sent.messages)).toContain("Setting: Pharmacy. Be careful here");
  });

  // Last: it leaves Groq cooling in this route's memory.
  it("says the day's allowance is used up when Groq answers 429 with tokens per day", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"error":{"message":"Rate limit reached on tokens per day (TPD)"}}', { status: 429, headers: { "retry-after": "900" } })));
    const res = await POST(req(body));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable", reason: "daily", retryAfterSec: 900 });
    expect(res.headers.get("retry-after")).toBe("900");
  });
});

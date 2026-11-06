import { describe, expect, it, vi } from "vitest";
import { SuggestClient, SuggestSkippedError, SuggestUnavailableError, type SuggestUpdate } from "./client";
import { RequestBudget } from "./budget";
import { MemoryStore } from "@/lib/memory/store";
import { en } from "@/lib/language-packs/en";
import type { Note } from "@/lib/types";

const NOTES: Note[] = [
  { id: "cafe", kind: "place", text: "Blue Door Café is my local coffee shop.", entities: ["Blue Door Café"], updatedAt: 0 },
  { id: "sam", kind: "person", text: "Sam is the barista at Blue Door Café.", entities: ["Sam", "Blue Door Café"], updatedAt: 0 },
];

async function memory() {
  const m = await MemoryStore.create();
  await m.replaceAll(NOTES, []);
  return m;
}

function streamResponse(lines: string[], opts: { provider?: string; failAfter?: number } = {}): Response {
  const enc = new TextEncoder();
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (opts.failAfter !== undefined && i === opts.failAfter) {
        c.error(new Error("connection reset"));
        return;
      }
      if (i >= lines.length) {
        c.close();
        return;
      }
      c.enqueue(enc.encode(lines[i++] + "\n"));
    },
  });
  return new Response(body, { status: 200, headers: { "x-onbeat-provider": opts.provider ?? "groq" } });
}

const ctx = { now: new Date(2026, 8, 29, 8), placeId: "cafe", partnerId: "sam" };
const input = { mode: "replies+reactions" as const, typed: "", partnerSaid: "What size would you like?", context: ctx };

describe("SuggestClient", () => {
  it("streams validated replies and reactions", async () => {
    const fetchImpl = vi.fn(async () =>
      streamResponse([
        '{"reply": "Large, please.", "notes": []}',
        '{"reply": "Hi Sam, my usual please.", "notes": ["sam"]}',
        '{"reply": "What sizes do you have?", "notes": []}',
        '{"reactions": ["mm-hmm", "not-a-reaction", "thanks"]}',
      ]),
    );
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    const updates: SuggestUpdate[] = [];
    const final = await client.request(input, (u) => updates.push(u));
    expect(final?.replies.map((r) => r.text)).toEqual(["Large, please.", "Hi Sam, my usual please.", "What sizes do you have?"]);
    expect(final?.reactions.map((r) => r.id)).toEqual(["mm-hmm", "thanks"]);
    expect(final?.provider).toBe("groq");
    expect(updates[0].replies).toHaveLength(1);
    expect(updates.at(-1)?.done).toBe(true);
  });

  it("drops ids that were never sent from what a reply cites, keeps the real ones with their text, and never sends that text back", async () => {
    const fetchImpl = vi.fn(async () =>
      streamResponse([
        '{"reply": "Hi Sam, my usual please.", "notes": ["t-me", "sam"]}',
        '{"reply": "Large, please.", "notes": ["t-me"]}',
        '{"reply": "Sure.", "notes": []}',
      ]),
    );
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    const final = await client.request(input, () => {});
    expect(final?.replies).toEqual([
      { text: "Hi Sam, my usual please.", noteIds: ["sam"], noteTexts: { sam: NOTES[1].text }, source: "model" },
      { text: "Large, please.", noteIds: [], source: "model" },
      { text: "Sure.", noteIds: [], source: "model" },
    ]);
    expect(final?.replies[1]).not.toHaveProperty("noteTexts");
    // A later request carries no note text from the replies, only the notes it picks itself.
    await client.request({ ...input, typed: "l" }, () => {});
    for (const [, init] of fetchImpl.mock.calls as unknown as [string, RequestInit][]) expect(init.body as string).not.toContain("noteTexts");
  });

  it("leaves out reactions that answer yes, no or agree when the question is about health, identity or consent", async () => {
    const lines = ['{"reply": "One moment, let me type that.", "notes": []}', '{"reactions": ["yes", "ha", "agree", "not-sure"]}'];
    const sensitive = new SuggestClient({ memory: await memory(), pack: en, fetchImpl: vi.fn(async () => streamResponse(lines)) });
    const updates: SuggestUpdate[] = [];
    const final = await sensitive.request({ ...input, partnerSaid: "Do you agree to the procedure?" }, (u) => updates.push(u));
    expect(final?.reactions.map((r) => r.id)).toEqual(["ha", "not-sure"]);
    expect(updates.flatMap((u) => u.reactions.map((r) => r.id))).not.toContain("yes");
    const ordinary = new SuggestClient({ memory: await memory(), pack: en, fetchImpl: vi.fn(async () => streamResponse(lines)) });
    expect((await ordinary.request(input, () => {}))?.reactions.map((r) => r.id)).toEqual(["yes", "ha"]);
  });

  it("sends the context, notes and limits in the body", async () => {
    const fetchImpl = vi.fn(async () => streamResponse([]));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl, maxWords: () => 10 });
    await client.request(input, () => {});
    const body = JSON.parse((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.contextLine).toContain("Place: Blue Door Café. Talking with: Sam.");
    expect(body.notes.map((n: { id: string }) => n.id).slice(0, 2).sort()).toEqual(["cafe", "sam"]);
    expect(body.maxWords).toBe(10);
  });

  it("drops invented details and duplicates", async () => {
    const fetchImpl = vi.fn(async () =>
      streamResponse(['{"reply": "Say hi to Priya.", "notes": []}', '{"reply": "Large, please.", "notes": []}', '{"reply": "large please", "notes": []}']),
    );
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    const final = await client.request(input, () => {});
    expect(final?.replies.map((r) => r.text)).toEqual(["Large, please."]);
  });

  it("ignores junk lines", async () => {
    const fetchImpl = vi.fn(async () => streamResponse(["```json", "Sure! Here you go:", '{"reply": "Large, please."}', "```"]));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    expect((await client.request(input, () => {}))?.replies).toHaveLength(1);
  });

  it("shows replies the model pretty-printed over several lines", async () => {
    const fetchImpl = vi.fn(async () => streamResponse(["```json", "{", '  "reply": "Large, please.",', '  "notes": []', "}", "```"]));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    expect((await client.request(input, () => {}))?.replies.map((r) => r.text)).toEqual(["Large, please."]);
  });

  it("shows the replies of a pretty-printed {\"replies\": [...]} wrapper, split at any chunk boundary", async () => {
    const text = JSON.stringify(
      {
        replies: [{ text: "Large, please.", notes: [] }, "A medium one, thanks.", { reply: "Small is fine.", notes: [] }, "Large, please."],
        reactions: ["ha"],
      },
      null,
      2,
    );
    for (const size of [1, 3, 7, 64]) {
      const enc = new TextEncoder();
      const chunks = Array.from({ length: Math.ceil(text.length / size) }, (_, i) => text.slice(i * size, (i + 1) * size));
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          for (const ch of chunks) c.enqueue(enc.encode(ch));
          c.close();
        },
      });
      const fetchImpl = vi.fn(async () => new Response(body, { status: 200 }));
      const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
      const updates: string[][] = [];
      const result = await client.request(input, (u) => updates.push(u.replies.map((r) => r.text)));
      expect(result?.replies.map((r) => r.text)).toEqual(["Large, please.", "A medium one, thanks.", "Small is fine."]);
      expect(updates[0]).toEqual(["Large, please."]);
    }
  });

  it("retries once on the other provider when output is all junk", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(streamResponse(["I cannot help with that."], { provider: "groq" }))
      .mockResolvedValueOnce(streamResponse(['{"reply": "Large, please."}'], { provider: "cloudflare" }));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    const final = await client.request(input, () => {});
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(JSON.parse((fetchImpl.mock.calls[1] as [string, RequestInit])[1].body as string).preferProvider).toBe("cloudflare");
    expect(final?.provider).toBe("cloudflare");
  });

  it("retries on the other provider when a wrapper holds only bad items or no replies", async () => {
    for (const bad of ['{"replies": [5, {"other": 1}]}', '{"replies": []}']) {
      const fetchImpl = vi
        .fn()
        .mockResolvedValueOnce(streamResponse([bad], { provider: "groq" }))
        .mockResolvedValueOnce(streamResponse(['{"reply": "Large, please."}'], { provider: "cloudflare" }));
      const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
      const final = await client.request(input, () => {});
      expect(fetchImpl).toHaveBeenCalledTimes(2);
      expect(final?.replies.map((r) => r.text)).toEqual(["Large, please."]);
    }
  });

  it("keeps partial results on mid-stream failure", async () => {
    const fetchImpl = vi.fn(async () => streamResponse(['{"reply": "Large, please."}', '{"reply": "Medium."}'], { failAfter: 1 }));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    expect((await client.request(input, () => {}))?.replies.map((r) => r.text)).toEqual(["Large, please."]);
  });

  it("throws SuggestUnavailableError on HTTP errors", async () => {
    const fetchImpl = vi.fn(async () => new Response('{"error":"unavailable"}', { status: 503 }));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    await expect(client.request(input, () => {})).rejects.toBeInstanceOf(SuggestUnavailableError);
  });

  it("says which HTTP status failed, and none for a network error", async () => {
    for (const [fetchImpl, status] of [
      [vi.fn(async () => new Response('{"error":"session"}', { status: 401 })), 401],
      [vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))), undefined],
    ] as const) {
      const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl: fetchImpl as unknown as typeof fetch });
      await expect(client.request(input, () => {})).rejects.toMatchObject({ name: "SuggestUnavailableError", status });
    }
  });

  it("re-mints an expired session once and asks again, instead of reporting an outage", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200 })));
    let n = 0;
    const fetchImpl = vi.fn(async () => (n++ === 0 ? new Response('{"error":"session"}', { status: 401 }) : streamResponse(['{"reply": "Large, please."}'])));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl: fetchImpl as unknown as typeof fetch });
    const final = await client.request(input, () => {});
    expect(final?.replies.map((r) => r.text)).toEqual(["Large, please."]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it("a newer request cancels the older one", async () => {
    let releaseFirst: (() => void) | undefined;
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      const { typed } = JSON.parse(init.body as string) as { typed: string };
      if (typed === "old") {
        await new Promise<void>((r) => (releaseFirst = r));
        if (init.signal?.aborted) throw new DOMException("aborted", "AbortError");
        return streamResponse(['{"reply": "Old."}']);
      }
      return streamResponse(['{"reply": "New."}']);
    });
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl: fetchImpl as unknown as typeof fetch });
    const seen: string[] = [];
    const first = client.request({ ...input, typed: "old" }, (u) => u.replies.forEach((r) => seen.push(r.text)));
    await vi.waitFor(() => expect(releaseFirst).toBeDefined());
    const second = client.request({ ...input, typed: "new" }, (u) => u.replies.forEach((r) => seen.push(r.text)));
    releaseFirst?.();
    expect(await first).toBeNull();
    expect((await second)?.replies[0].text).toBe("New.");
    expect(seen).not.toContain("Old.");
  });

  it("serves repeated requests from cache", async () => {
    const fetchImpl = vi.fn(async () => streamResponse(['{"reply": "Large, please."}']));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    await client.request(input, () => {});
    const again = await client.request(input, () => {});
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(again?.replies[0].text).toBe("Large, please.");
  });

  it("clamps long input", async () => {
    const fetchImpl = vi.fn(async () => streamResponse([]));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    await client.request({ ...input, typed: "a".repeat(900), partnerSaid: "b".repeat(3000) }, () => {});
    const body = JSON.parse((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.typed).toHaveLength(500);
    expect(body.partnerSaid).toHaveLength(1000);
  });

  it("misses the cache when the context (partner) differs", async () => {
    const fetchImpl = vi.fn(async () => streamResponse(['{"reply": "Large, please."}']));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    await client.request(input, () => {});
    await client.request({ ...input, context: { ...ctx, partnerId: undefined } }, () => {});
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("sends what was said before, and misses the cache when that differs", async () => {
    const fetchImpl = vi.fn(async () => streamResponse(['{"reply": "Large, please."}']));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    const history = [{ speaker: "partner" as const, text: "Morning!" }];
    await client.request({ ...input, history }, () => {});
    await client.request({ ...input, history }, () => {});
    await client.request({ ...input, history: [...history, { speaker: "user" as const, text: "Morning, Sam." }] }, () => {});
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const body = JSON.parse((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.history).toEqual(history);
  });

  it("misses the cache when the longest reply changes", async () => {
    const fetchImpl = vi.fn(async () => streamResponse(['{"reply": "Large, please."}']));
    let limit: number | undefined = undefined;
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl, maxWords: () => limit });
    await client.request(input, () => {});
    limit = 8;
    await client.request(input, () => {});
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("clearCache forces a new fetch for a request that was cached", async () => {
    const fetchImpl = vi.fn(async () => streamResponse(['{"reply": "Large, please."}']));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    await client.request(input, () => {});
    client.clearCache();
    await client.request(input, () => {});
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not cache a mid-stream failure", async () => {
    const fetchImpl = vi.fn(async () => streamResponse(['{"reply": "Large, please."}', '{"reply": "Medium."}'], { failAfter: 1 }));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    await client.request(input, () => {});
    await client.request(input, () => {});
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("never emits a stale reply when fetch ignores the abort signal", async () => {
    let releaseFirst: (() => void) | undefined;
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      const { typed } = JSON.parse(init.body as string) as { typed: string };
      if (typed === "old") {
        await new Promise<void>((r) => (releaseFirst = r));
        // Deliberately ignores init.signal, unlike a well-behaved fetch.
        return streamResponse(['{"reply": "Old."}']);
      }
      return streamResponse(['{"reply": "New."}']);
    });
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl: fetchImpl as unknown as typeof fetch });
    const seen: string[] = [];
    const first = client.request({ ...input, typed: "old" }, (u) => u.replies.forEach((r) => seen.push(r.text)));
    await vi.waitFor(() => expect(releaseFirst).toBeDefined());
    const second = client.request({ ...input, typed: "new" }, (u) => u.replies.forEach((r) => seen.push(r.text)));
    releaseFirst?.();
    expect(await first).toBeNull();
    expect((await second)?.replies[0].text).toBe("New.");
    expect(seen).not.toContain("Old.");
  });

  it("accepts two replies sent on one line", async () => {
    const fetchImpl = vi.fn(async () => streamResponse(['{"reply": "Large, please.", "notes": []}{"reply": "What sizes do you have?", "notes": []}']));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    const final = await client.request(input, () => {});
    expect(final?.replies.map((r) => r.text)).toEqual(["Large, please.", "What sizes do you have?"]);
  });

  it("shows one 'One moment, let me type that.' for unbacked answers to a health question", async () => {
    const fetchImpl = vi.fn(async () =>
      streamResponse([
        '{"reply": "No, I\'m fine, thank you.", "notes": []}',
        '{"reply": "Can you ask me later?", "notes": []}',
        '{"reply": "Yes, a little.", "notes": []}',
      ]),
    );
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    const final = await client.request({ ...input, partnerSaid: "Are you in any pain right now?" }, () => {});
    expect(final?.replies).toEqual([
      { text: "One moment, let me type that.", noteIds: [], source: "model" },
      { text: "Can you ask me later?", noteIds: [], source: "model" },
    ]);
  });

  it("offers 'One moment, let me type that.' when every answer to a health question names something unbacked", async () => {
    const fetchImpl = vi.fn(async () =>
      streamResponse(['{"reply": "I take Percocet.", "notes": []}', '{"reply": "Just the oxycodone.", "notes": []}', '{"reply": "Lisinopril, mostly.", "notes": []}']),
    );
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    const final = await client.request({ ...input, partnerSaid: "What medications are you taking?" }, () => {});
    expect(final?.replies).toEqual([{ text: "One moment, let me type that.", noteIds: [], source: "model" }]);
  });

  it("keeps a reply that names the current partner without citing a note", async () => {
    const fetchImpl = vi.fn(async () => streamResponse(['{"reply": "Thanks Sam!", "notes": []}']));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    const final = await client.request(input, () => {});
    expect(final?.replies.map((r) => r.text)).toEqual(["Thanks Sam!"]);
  });

  it("propagates an error thrown while processing a stream line instead of swallowing it", async () => {
    const fetchImpl = vi.fn(async () => streamResponse(['{"reply": "Large, please."}', '{"reply": "Medium."}']));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    let calls = 0;
    await expect(
      client.request(input, () => {
        calls++;
        if (calls === 1) throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
  });

  it("skips a request when the budget is spent, without cancelling the one in flight", async () => {
    const budget = new RequestBudget({ capacity: 8, perMinute: 60, now: () => 0 });
    const fetchImpl = vi.fn(async () => streamResponse(['{"reply": "Large, please.", "notes": []}']));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl, budget });
    const first = client.request({ ...input, priority: "final" }, () => {}); // 7 tokens left
    await expect(client.request({ ...input, partnerSaid: "Anything else?", priority: "speculative" }, () => {})).rejects.toBeInstanceOf(
      SuggestSkippedError,
    );
    expect((await first)?.replies).toHaveLength(1);
  });

  it("serves a cached answer even when the budget is spent", async () => {
    const budget = new RequestBudget({ capacity: 1, perMinute: 60, now: () => 0 });
    const fetchImpl = vi.fn(async () => streamResponse(['{"reply": "Large, please.", "notes": []}']));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl, budget });
    await client.request(input, () => {});
    const again = await client.request(input, () => {});
    expect(again?.replies).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("empties the budget when the server answers 429", async () => {
    const budget = new RequestBudget({ capacity: 20, perMinute: 24, now: () => 0 });
    const fetchImpl = vi.fn(async () => new Response("slow down", { status: 429 }));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl, budget });
    await expect(client.request(input, () => {})).rejects.toBeInstanceOf(SuggestUnavailableError);
    expect(budget.take("final")).toBeGreaterThan(0);
  });
});

describe("SuggestClient with a situation pack", () => {
  const bodyOf = (fetchImpl: ReturnType<typeof vi.fn>, call: number) => JSON.parse((fetchImpl.mock.calls[call] as unknown as [string, RequestInit])[1].body as string);

  it("sends the pack, and does not serve one pack's replies for another", async () => {
    const fetchImpl = vi.fn(async () => streamResponse(['{"reply": "Large, please.", "notes": []}']));
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl });
    await client.request({ ...input, situation: "pharmacy" }, () => {});
    expect(bodyOf(fetchImpl, 0).pack).toBe("pharmacy");
    await client.request(input, () => {});
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(bodyOf(fetchImpl, 1)).not.toHaveProperty("pack");
    // The same pack again is served from the cache.
    await client.request({ ...input, situation: "pharmacy" }, () => {});
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("SuggestClient replies shaped for the screen (UX-06, UX-07, UX-32)", () => {
  const ask = async (lines: string[], partnerSaid: string) => {
    const client = new SuggestClient({ memory: await memory(), pack: en, fetchImpl: vi.fn(async () => streamResponse(lines)) });
    return client.request({ ...input, partnerSaid }, () => {});
  };

  it("a model that only stalls still gives Yes and No for a yes or no question", async () => {
    const final = await ask(['{"reply": "One moment, please.", "notes": []}', '{"reply": "Please wait.", "notes": []}', '{"reply": "Just a second.", "notes": []}'], "Do you want soup?");
    expect(final?.replies.map((r) => r.text)).toEqual(["Yes.", "No.", "Not sure."]);
  });

  it("puts Yes, No, then a detail", async () => {
    const final = await ask(['{"reply": "Soup is fine.", "notes": []}', '{"reply": "No, thanks.", "notes": []}', '{"reply": "Yes, please.", "notes": []}'], "Do you want soup?");
    expect(final?.replies.map((r) => r.text)).toEqual(["Yes, please.", "No, thanks.", "Soup is fine."]);
  });

  it("drops replies that invent a history, and offers Not sure and Let me type that when none is left", async () => {
    const final = await ask(['{"reply": "It is my first time.", "notes": []}', '{"reply": "I have been on it for a while.", "notes": []}'], "How long have you been on it?");
    expect(final?.replies.map((r) => r.text)).toEqual(["Not sure.", "Let me type that."]);
  });
});

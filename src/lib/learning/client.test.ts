import { describe, expect, it, vi } from "vitest";
import { postLearnBatch } from "./client";
import type { LearnRequest } from "./protocol";

const body: LearnRequest = { today: "2026-09-30", lines: [{ id: "a", speaker: "user", text: "Hi" }], notes: [] };
const respond = (status: number, data: unknown) => vi.fn(async () => new Response(JSON.stringify(data), { status })) as unknown as typeof fetch;

describe("postLearnBatch", () => {
  it("posts the batch and returns well-formed proposals only", async () => {
    const good = { action: "add", kind: "preference", text: "I like tea.", lineIds: ["a"] };
    const fetchImpl = respond(200, { proposals: [good, { action: "add", kind: "friend", text: "x", lineIds: ["a"] }] });
    expect(await postLearnBatch(body, fetchImpl)).toEqual({ ok: true, proposals: [good] });
    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe("/api/learn");
    expect(JSON.parse(init.body)).toEqual(body);
  });

  it("does not retry today when the day's allowance is used up or learning is switched off", async () => {
    expect(await postLearnBatch(body, respond(429, { error: "daily_cap" }))).toEqual({ ok: false, retry: false, reason: "daily_cap" });
    expect(await postLearnBatch(body, respond(503, { error: "paused" }))).toEqual({ ok: false, retry: false, reason: "paused" });
  });

  it("retries later when the service is busy, unreachable or answers nonsense", async () => {
    expect(await postLearnBatch(body, respond(503, { error: "unavailable" }))).toEqual({ ok: false, retry: true });
    expect(await postLearnBatch(body, respond(429, { error: "rate_limited" }))).toEqual({ ok: false, retry: true });
    expect(await postLearnBatch(body, respond(200, { nope: true }))).toEqual({ ok: false, retry: true });
    const offline = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    expect(await postLearnBatch(body, offline)).toEqual({ ok: false, retry: true });
  });

  it("gives up on a batch the server refuses, so it isn't sent forever", async () => {
    expect(await postLearnBatch(body, respond(400, { error: "invalid_request" }))).toEqual({ ok: false, retry: false });
    expect(await postLearnBatch(body, respond(413, { error: "too_large" }))).toEqual({ ok: false, retry: false });
    expect(await postLearnBatch(body, respond(403, { error: "forbidden" }))).toEqual({ ok: false, retry: false });
  });

  it("re-mints an expired session once and sends the batch again", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => { calls.push(url); return new Response("<html>", { status: 200 }); }));
    let n = 0;
    const fetchImpl = vi.fn(async () => (n++ === 0 ? new Response('{"error":"session"}', { status: 401 }) : new Response('{"proposals":[]}', { status: 200 }))) as unknown as typeof fetch;
    expect(await postLearnBatch(body, fetchImpl)).toEqual({ ok: true, proposals: [] });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(calls).toEqual(["/"]);
    vi.unstubAllGlobals();
  });
});

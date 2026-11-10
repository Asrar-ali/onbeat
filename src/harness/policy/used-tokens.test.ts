// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { counterStore } from "@/lib/server/quota";
import { consumeApproval } from "./approval";
import { memoryUsedTokens, upstashUsedTokens, usedTokens } from "./used-tokens";

describe("used approval tokens", () => {
  it("in memory: used once, forgotten only after it expires", async () => {
    let t = 0;
    const store = memoryUsedTokens(() => t);
    expect(await store.markUsed("a", 60)).toBe(true);
    expect(await store.markUsed("a", 60)).toBe(false);
    t = 59_000;
    expect(await store.markUsed("a", 60)).toBe(false);
    t = 61_000;
    expect(await store.markUsed("a", 60)).toBe(true);
  });

  it("heavy quota traffic doesn't evict a used token", async () => {
    const store = usedTokens({});
    const token = `${Date.now()}.0.${"x".repeat(43)}`;
    expect(await consumeApproval(token, Date.now() + 3_600_000, store)).toBe(true);
    // The quota counters have their own map, which drops old keys past 5,000.
    const quota = counterStore({});
    for (let i = 0; i < 6000; i++) await quota.incr(`onbeat:min:suggest:flood-${i}`, 60);
    expect(await consumeApproval(token, Date.now() + 3_600_000, store)).toBe(false);
  });

  it("in Upstash: SET NX says first use or not, and any failure throws", async () => {
    const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
    const first = answer([{ result: "OK" }]);
    expect(await upstashUsedTokens("https://up.example", "t", first as unknown as typeof fetch).markUsed("k", 60)).toBe(true);
    expect(JSON.parse(String((first.mock.calls[0] as unknown as [string, RequestInit])[1].body))).toEqual([["SET", "k", "1", "EX", "60", "NX"]]);
    expect(await upstashUsedTokens("https://up.example", "t", answer([{ result: null }]) as unknown as typeof fetch).markUsed("k", 60)).toBe(false);
    for (const bad of [answer([{ result: "OK" }], 500), answer([{ error: "ERR" }]), answer([]), vi.fn(async () => Promise.reject(new TypeError("down")))]) {
      await expect(upstashUsedTokens("https://up.example", "t", bad as unknown as typeof fetch).markUsed("k", 60)).rejects.toThrow();
    }
  });

  it("uses Upstash when it is set up", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify([{ result: "OK" }])));
    await usedTokens({ UPSTASH_REDIS_REST_URL: "https://up.example", UPSTASH_REDIS_REST_TOKEN: "t" }, fetchImpl as unknown as typeof fetch).markUsed("k", 60);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});

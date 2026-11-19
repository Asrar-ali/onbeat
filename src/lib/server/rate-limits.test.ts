// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { AllProvidersFailedError, classifyRateLimit, createCooldown, providerConfigs, streamCompletion, DAILY_COOLDOWN_MAX_MS, DAILY_COOLDOWN_MIN_MS } from "./providers";
import { unavailable } from "./unavailable";
import { createRateLimiter, ipLimitFactor } from "./rate-limit";

const messages = [{ role: "user" as const, content: "hi" }];
const groqOnly = providerConfigs({ GROQ_API_KEY: "g" } as unknown as NodeJS.ProcessEnv);
const withFallback = providerConfigs({ GROQ_API_KEY: "g", GROQ_FALLBACK_MODEL: "llama-3.1-8b-instant" } as unknown as NodeJS.ProcessEnv);

const TPD = JSON.stringify({ error: { message: "Rate limit reached for model X in organization Y service tier on_demand on tokens per day (TPD): Limit 200000, Used 199990", type: "tokens" } });
const TPM = JSON.stringify({ error: { message: "Rate limit reached ... on tokens per minute (TPM): Limit 8000", type: "tokens" } });

function ok(text: string): Response {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`));
        c.enqueue(enc.encode("data: [DONE]\n\n"));
        c.close();
      },
    }),
    { status: 200 },
  );
}

describe("classifyRateLimit", () => {
  it("tells a per-day limit from a per-minute one", () => {
    expect(classifyRateLimit("12", TPM)).toEqual({ kind: "minute", retryAfterMs: 12_000 });
    expect(classifyRateLimit(null, TPM)).toEqual({ kind: "minute", retryAfterMs: 30_000 });
    expect(classifyRateLimit("40", TPD)).toEqual({ kind: "daily", retryAfterMs: DAILY_COOLDOWN_MIN_MS });
    expect(classifyRateLimit("99999", TPD)).toEqual({ kind: "daily", retryAfterMs: DAILY_COOLDOWN_MAX_MS });
    expect(classifyRateLimit("1200", TPD).retryAfterMs).toBe(1_200_000);
  });
});

describe("streamCompletion limits", () => {
  it("fails with a daily limit and keeps Groq cooling for minutes, not seconds", async () => {
    const cooldown = createCooldown();
    const fetchImpl = vi.fn(async () => new Response(TPD, { status: 429, headers: { "retry-after": "30" } }));
    const err = await streamCompletion(messages, { order: ["groq"], configs: groqOnly, fetchImpl: fetchImpl as unknown as typeof fetch, cooldown }).catch((e) => e);
    expect(err).toBeInstanceOf(AllProvidersFailedError);
    expect(err.limit.kind).toBe("daily");
    expect(cooldown.limit?.("groq")?.kind).toBe("daily");
    // The next request does not call Groq at all and still knows why.
    const again = await streamCompletion(messages, { order: ["groq"], configs: groqOnly, fetchImpl: fetchImpl as unknown as typeof fetch, cooldown }).catch((e) => e);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(again.limit.kind).toBe("daily");
    expect(again.limit.retryAfterMs).toBeGreaterThan(DAILY_COOLDOWN_MIN_MS - 5_000);
  });

  it("reports a per-minute limit as minute", async () => {
    const fetchImpl = vi.fn(async () => new Response(TPM, { status: 429, headers: { "retry-after": "8" } }));
    const err = await streamCompletion(messages, { order: ["groq"], configs: groqOnly, fetchImpl: fetchImpl as unknown as typeof fetch, cooldown: createCooldown() }).catch((e) => e);
    expect(err.limit).toEqual({ kind: "minute", retryAfterMs: 8_000 });
  });

  it("does not put a cooldown on a 413", async () => {
    const cooldown = createCooldown();
    const fetchImpl = vi.fn(async () => new Response("too large", { status: 413 }));
    const err = await streamCompletion(messages, { order: ["groq"], configs: groqOnly, fetchImpl: fetchImpl as unknown as typeof fetch, cooldown }).catch((e) => e);
    expect(err.limit).toBeUndefined();
    expect(cooldown.isCooling("groq")).toBe(false);
  });

  it("tries GROQ_FALLBACK_MODEL when the main model is rate limited, and not before", async () => {
    const models: string[] = [];
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      const model = JSON.parse(init.body as string).model as string;
      models.push(model);
      return model === "qwen/qwen3.8-27b" ? new Response(TPD, { status: 429 }) : ok("hello");
    });
    const cooldown = createCooldown();
    const r = await streamCompletion(messages, { order: ["groq"], configs: withFallback, fetchImpl: fetchImpl as unknown as typeof fetch, cooldown });
    expect(r.provider).toBe("groq");
    expect(models).toEqual(["qwen/qwen3.8-27b", "llama-3.1-8b-instant"]);
    // The main model is cooling: the next request goes straight to the second one.
    await streamCompletion(messages, { order: ["groq"], configs: withFallback, fetchImpl: fetchImpl as unknown as typeof fetch, cooldown });
    expect(models).toEqual(["qwen/qwen3.8-27b", "llama-3.1-8b-instant", "llama-3.1-8b-instant"]);
    // The fallback's request body has no reasoning field meant for Qwen.
    const body = JSON.parse((fetchImpl.mock.calls[1][1] as RequestInit).body as string);
    expect(body.reasoning_effort).toBe("none");
  });

  it("leaves the fallback unused while the main model works, and when it is unset", async () => {
    const models: string[] = [];
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      models.push(JSON.parse(init.body as string).model);
      return ok("x");
    });
    await streamCompletion(messages, { order: ["groq"], configs: withFallback, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(models).toEqual(["qwen/qwen3.8-27b"]);
    expect(groqOnly.groq.fallbackModel).toBeUndefined();
  });

  it("does not try the fallback after a timeout", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("network");
    });
    await streamCompletion(messages, { order: ["groq"], configs: withFallback, fetchImpl: fetchImpl as unknown as typeof fetch }).catch(() => {});
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("unavailable", () => {
  it("says why and when, without any provider text", async () => {
    const res = unavailable(new AllProvidersFailedError("groq: HTTP 429", { kind: "daily", retryAfterMs: 600_000 }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable", reason: "daily", retryAfterSec: 600 });
    expect(res.headers.get("retry-after")).toBe("600");
    expect(await unavailable(new AllProvidersFailedError("x")).json()).toEqual({ error: "unavailable", reason: "busy" });
  });
});

describe("IP_LIMIT_FACTOR", () => {
  it("is 1 unless set to a whole number, at most 50", () => {
    expect(ipLimitFactor({})).toBe(1);
    expect(ipLimitFactor({ IP_LIMIT_FACTOR: "5" })).toBe(5);
    expect(ipLimitFactor({ IP_LIMIT_FACTOR: "999" })).toBe(50);
    expect(ipLimitFactor({ IP_LIMIT_FACTOR: "abc" })).toBe(1);
  });
  it("raises the per-address limiter", () => {
    vi.stubEnv("IP_LIMIT_FACTOR", "3");
    const rl = createRateLimiter({ limit: 2, windowMs: 1000, now: () => 0 });
    expect([1, 2, 3, 4, 5, 6, 7].map(() => rl.check("a")).filter(Boolean)).toHaveLength(6);
    vi.unstubAllEnvs();
  });
});

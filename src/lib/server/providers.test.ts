// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AllProvidersFailedError, createCooldown, providerIsCooling, groqExtraBody, providerConfigs, providerOrder, resetLocalLoadedCache, retryAfterMs, streamCompletion } from "./providers";

// What the local server said about its model is remembered per process; every test starts without it.
beforeEach(() => resetLocalLoadedCache());

const configs = providerConfigs({ GROQ_API_KEY: "g", CLOUDFLARE_API_TOKEN: "c", CLOUDFLARE_ACCOUNT_ID: "acc" } as unknown as NodeJS.ProcessEnv);
const messages = [{ role: "user" as const, content: "hi" }];

function sse(parts: string[], delayMs = 0): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(c) {
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      for (const p of parts) c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`));
      c.enqueue(enc.encode("data: [DONE]\n\n"));
      c.close();
    },
  });
  return new Response(body, { status: 200 });
}

/** Sends one token, then never sends anything again. */
function stalling(first: string): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: first } }] })}\n\n`));
    },
  });
  return new Response(body, { status: 200 });
}

async function collect(gen: AsyncGenerator<string>) {
  let s = "";
  for await (const d of gen) s += d;
  return s;
}

describe("streamCompletion", () => {
  it("streams from the first provider", async () => {
    const fetchImpl = vi.fn(async () => sse(["Hel", "lo"]));
    const r = await streamCompletion(messages, { order: ["groq", "cloudflare"], configs, fetchImpl });
    expect(r.provider).toBe("groq");
    expect(await collect(r.deltas)).toBe("Hello");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("api.groq.com");
    expect(JSON.parse(init.body as string)).toMatchObject({ model: "qwen/qwen3.8-27b", stream: true, reasoning_effort: "none" });
  });

  it("falls back on HTTP 429", async () => {
    const fetchImpl = vi.fn(async (url: string) => (url.includes("groq") ? new Response("busy", { status: 429 }) : sse(["ok"])));
    const r = await streamCompletion(messages, { order: ["groq", "cloudflare"], configs, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(r.provider).toBe("cloudflare");
    expect(await collect(r.deltas)).toBe("ok");
  });

  it("falls back when the first token is too slow", async () => {
    const fetchImpl = vi.fn(async (url: string) => (url.includes("groq") ? sse(["late"], 200) : sse(["fast"])));
    const r = await streamCompletion(messages, { order: ["groq", "cloudflare"], configs, fetchImpl: fetchImpl as unknown as typeof fetch, firstTokenTimeoutMs: 50 });
    expect(r.provider).toBe("cloudflare");
  });

  it("skips providers without a key", async () => {
    const onlyCloudflare = providerConfigs({ CLOUDFLARE_API_TOKEN: "c", CLOUDFLARE_ACCOUNT_ID: "acc" } as unknown as NodeJS.ProcessEnv);
    const fetchImpl = vi.fn(async () => sse(["x"]));
    const r = await streamCompletion(messages, { order: ["groq", "cloudflare"], configs: onlyCloudflare, fetchImpl });
    expect(r.provider).toBe("cloudflare");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("throws when every provider fails", async () => {
    const fetchImpl = vi.fn(async () => new Response("down", { status: 503 }));
    await expect(streamCompletion(messages, { order: ["groq", "cloudflare"], configs, fetchImpl })).rejects.toBeInstanceOf(AllProvidersFailedError);
  });

  it("stops calling further providers once the client disconnects", async () => {
    const clientController = new AbortController();
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      if (url.includes("groq")) {
        const body = new ReadableStream<Uint8Array>({
          start(c) {
            const onAbort = () => c.error(new DOMException("aborted", "AbortError"));
            if (init.signal?.aborted) onAbort();
            else init.signal?.addEventListener("abort", onAbort, { once: true });
            // Never enqueues content: the client disconnects before any token arrives.
          },
        });
        return new Response(body, { status: 200 });
      }
      return sse(["fast"]);
    });
    const resultPromise = streamCompletion(messages, {
      order: ["groq", "cloudflare"],
      configs,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      signal: clientController.signal,
    });
    // Let the groq fetch start before the client goes away.
    await new Promise((r) => setTimeout(r, 10));
    clientController.abort();
    await expect(resultPromise).rejects.toBeInstanceOf(AllProvidersFailedError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("tells whether any route's cooldown is holding a provider (for the health page), but not a test's own clock", () => {
    expect(providerIsCooling("cooling-probe")).toBe(false);
    createCooldown(() => 0).block("cooling-probe", 10_000);
    expect(providerIsCooling("cooling-probe")).toBe(false);
    const routeCooldown = createCooldown();
    routeCooldown.block("cooling-probe", 10_000);
    expect(providerIsCooling("cooling-probe")).toBe(true);
    expect(providerIsCooling("another-probe")).toBe(false);
  });

  it("skips a provider that is cooling down after a 429", async () => {
    const cooldown = createCooldown();
    const fetchImpl = vi.fn(async (url: string) =>
      url.includes("groq") ? new Response("busy", { status: 429, headers: { "retry-after": "20" } }) : sse(["ok"]),
    );
    const ask = () => streamCompletion(messages, { order: ["groq", "cloudflare"], configs, fetchImpl: fetchImpl as unknown as typeof fetch, cooldown });
    await ask();
    const r = await ask();
    expect(r.provider).toBe("cloudflare");
    expect(fetchImpl.mock.calls.filter(([u]) => String(u).includes("groq"))).toHaveLength(1);
  });

  it("a decommissioned-model error disables the provider for 10 minutes", async () => {
    let t = 0;
    const cooldown = createCooldown(() => t);
    const deadModels = createCooldown(() => t);
    const gone = () =>
      new Response(
        JSON.stringify({ error: { message: "The model `qwen/qwen3.8-27b` has been decommissioned and is no longer supported.", type: "invalid_request_error", code: "model_decommissioned" } }),
        { status: 400 },
      );
    const fetchImpl = vi.fn(async (url: string) => (url.includes("groq") ? gone() : sse(["ok"])));
    const ask = () => streamCompletion(messages, { order: ["groq", "cloudflare"], configs, fetchImpl: fetchImpl as unknown as typeof fetch, cooldown, deadModels });
    const groqCalls = () => fetchImpl.mock.calls.filter(([u]) => String(u).includes("groq")).length;

    expect((await ask()).provider).toBe("cloudflare");
    // Separate from the 429 cooldown, which is left alone.
    expect(cooldown.isCooling("groq")).toBe(false);
    t = 10 * 60_000 - 1;
    expect((await ask()).provider).toBe("cloudflare");
    expect(groqCalls()).toBe(1);
    t = 10 * 60_000 + 1;
    await ask();
    expect(groqCalls()).toBe(2);
  });

  it("also knows a model that doesn't exist, but not other refusals", async () => {
    const answers: [number, string, boolean][] = [
      [404, '{"error":{"message":"The model `x` does not exist or you do not have access to it.","code":"model_not_found"}}', true],
      [400, '{"errors":[{"message":"AiError: No such model @cf/meta/llama-9 or task","code":5007}],"success":false}', true],
      [404, '{"error":{"message":"model \\"qwen2.5:7bb\\" not found, try pulling it first","type":"api_error","param":null,"code":null}}', true],
      [400, '{"error":{"message":"Please reduce the length of the messages."}}', false],
      [503, '{"error":{"message":"The model is overloaded."}}', false],
    ];
    for (const [status, body, dead] of answers) {
      const deadModels = createCooldown();
      await expect(
        streamCompletion(messages, { order: ["groq"], configs, fetchImpl: vi.fn(async () => new Response(body, { status })), deadModels }),
      ).rejects.toBeInstanceOf(AllProvidersFailedError);
      expect(deadModels.isCooling("groq"), body).toBe(dead);
    }
  });

  it("fails a stream that stalls after the first token", async () => {
    const fetchImpl = vi.fn(async () => stalling("Hi"));
    const r = await streamCompletion(messages, { order: ["groq"], configs, fetchImpl, idleTimeoutMs: 50 });
    const got: string[] = [];
    await expect(
      (async () => {
        for await (const d of r.deltas) got.push(d);
      })(),
    ).rejects.toThrow(/stalled/);
    expect(got).toEqual(["Hi"]);
  });
});

describe("createCooldown", () => {
  it("blocks a provider until the time passes", () => {
    let t = 0;
    const c = createCooldown(() => t);
    c.block("groq", 1000);
    expect(c.isCooling("groq")).toBe(true);
    expect(c.isCooling("cloudflare")).toBe(false);
    t = 1001;
    expect(c.isCooling("groq")).toBe(false);
  });
});

describe("retryAfterMs", () => {
  it("reads seconds, defaults to 30 s and caps at 5 minutes", () => {
    expect(retryAfterMs("20")).toBe(20_000);
    expect(retryAfterMs(null)).toBe(30_000);
    expect(retryAfterMs("soon")).toBe(30_000);
    expect(retryAfterMs("9999")).toBe(300_000);
  });
});

describe("groqExtraBody", () => {
  it("turns reasoning off, or as low as the model allows", () => {
    expect(groqExtraBody("qwen/qwen3.8-27b")).toEqual({ reasoning_effort: "none" });
    expect(groqExtraBody("openai/gpt-oss-20b")).toEqual({ reasoning_effort: "low" });
    const env = { GROQ_API_KEY: "g", GROQ_MODEL: "openai/gpt-oss-20b" } as unknown as NodeJS.ProcessEnv;
    expect(providerConfigs(env).groq.extraBody).toEqual({ reasoning_effort: "low" });
  });
});

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
/** The calls that ask for an answer (the cold-start check on /api/ps is not one). */
const chatCalls = (fetchImpl: { mock: { calls: unknown[][] } }) =>
  fetchImpl.mock.calls.filter(([u]) => String(u).endsWith("/chat/completions")) as unknown as [string, RequestInit][];
const LOCAL = { LOCAL_LLM_URL: "http://127.0.0.1:11434/v1", LOCAL_LLM_MODEL: "qwen2.5:7b" };

describe("the local provider", () => {
  it("is unconfigured until LOCAL_LLM_URL is set, and points at /chat/completions", () => {
    expect(providerConfigs(env({})).local.apiKey).toBeUndefined();
    const local = providerConfigs(env(LOCAL)).local;
    expect(local.apiKey).toBeTruthy();
    expect(local.url).toBe("http://127.0.0.1:11434/v1/chat/completions");
    expect(local.model).toBe("qwen2.5:7b");
    // A trailing slash on the base URL makes no difference.
    expect(providerConfigs(env({ ...LOCAL, LOCAL_LLM_URL: "http://127.0.0.1:11434/v1/" })).local.url).toBe("http://127.0.0.1:11434/v1/chat/completions");
  });

  it("uses the local provider first when LOCAL_LLM_URL is set", async () => {
    const cfgs = providerConfigs(env({ ...LOCAL, GROQ_API_KEY: "g" }));
    expect(providerOrder(cfgs)[0]).toBe("local");
    expect(providerOrder(cfgs, "cloudflare")).toEqual(["cloudflare", "groq", "local"]);
    expect(providerOrder(providerConfigs(env({ GROQ_API_KEY: "g" })))).toEqual(["groq", "cloudflare"]);
    const fetchImpl = vi.fn(async () => sse(["hi"]));
    const r = await streamCompletion(messages, { order: providerOrder(cfgs), configs: cfgs, fetchImpl });
    expect(r.provider).toBe("local");
    expect(chatCalls(fetchImpl).map(([u]) => String(u))).toEqual(["http://127.0.0.1:11434/v1/chat/completions"]);
  });

  it("works with no Groq or Cloudflare keys at all", async () => {
    const cfgs = providerConfigs(env(LOCAL));
    const r = await streamCompletion(messages, { order: providerOrder(cfgs), configs: cfgs, fetchImpl: vi.fn(async () => sse(["a", "b"])) });
    expect(r.provider).toBe("local");
    expect(await collect(r.deltas)).toBe("ab");
  });

  it("falls back to the cloud providers when the local server is down", async () => {
    const cfgs = providerConfigs(env({ ...LOCAL, GROQ_API_KEY: "g" }));
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes("11434")) throw new TypeError("fetch failed");
      return sse(["cloud"]);
    });
    const r = await streamCompletion(messages, { order: providerOrder(cfgs), configs: cfgs, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(r.provider).toBe("groq");
  });

  it("skips the local provider for 30 s after a connection error or a first-token timeout", async () => {
    for (const failure of ["refused", "hung"] as const) {
      let t = 0;
      const cooldown = createCooldown(() => t);
      const cfgs = providerConfigs(env({ ...LOCAL, GROQ_API_KEY: "g", LOCAL_LLM_FIRST_TOKEN_MS: "30" }));
      const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
        if (!url.includes("11434")) return sse(["cloud"]);
        if (failure === "refused") throw new TypeError("fetch failed");
        return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
      });
      const ask = () => streamCompletion(messages, { order: providerOrder(cfgs), configs: cfgs, fetchImpl: fetchImpl as unknown as typeof fetch, cooldown });
      const localCalls = () => fetchImpl.mock.calls.filter(([u]) => String(u).includes("11434") && !String(u).endsWith("/api/ps")).length;

      expect((await ask()).provider, failure).toBe("groq");
      expect(localCalls()).toBe(1);
      t = 29_999;
      expect((await ask()).provider).toBe("groq");
      expect(localCalls(), `${failure}: still cooling`).toBe(1);
      t = 30_001;
      await ask();
      expect(localCalls(), `${failure}: tried again`).toBe(2);
    }
  });

  it("does not cool down a cloud provider for a timeout or a connection error", async () => {
    const cooldown = createCooldown();
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes("groq")) throw new TypeError("fetch failed");
      return sse(["ok"]);
    });
    await streamCompletion(messages, { order: ["groq", "cloudflare"], configs, fetchImpl: fetchImpl as unknown as typeof fetch, cooldown });
    expect(cooldown.isCooling("groq")).toBe(false);
  });

  it("omits Groq-only fields for the local provider", async () => {
    const cfgs = providerConfigs(env(LOCAL));
    const fetchImpl = vi.fn(async () => sse(["x"]));
    await streamCompletion(messages, { order: ["local"], configs: cfgs, fetchImpl });
    const body = JSON.parse(chatCalls(fetchImpl)[0][1].body as string);
    expect(body).not.toHaveProperty("reasoning_effort");
    expect(body).toMatchObject({ model: "qwen2.5:7b", stream: true, messages });
  });

  it("honours LOCAL_LLM_FIRST_TOKEN_MS", async () => {
    const slow = vi.fn(async (url: string) => (url.includes("11434") ? sse(["late"], 200) : sse(["fast"])));
    const ask = (e: Record<string, string>, firstTokenTimeoutMs?: number) => {
      const cfgs = providerConfigs(env({ ...LOCAL, GROQ_API_KEY: "g", ...e }));
      return streamCompletion(messages, { order: providerOrder(cfgs), configs: cfgs, fetchImpl: slow as unknown as typeof fetch, firstTokenTimeoutMs });
    };
    // A short budget gives up on the slow local model and fails over.
    expect((await ask({ LOCAL_LLM_FIRST_TOKEN_MS: "50" })).provider).toBe("groq");
    // The default (8 s) waits for it, even when the caller asks for the cloud's 1.5 s.
    expect((await ask({}, 20)).provider).toBe("local");
    // A bad value falls back to the default.
    expect((await ask({ LOCAL_LLM_FIRST_TOKEN_MS: "soon" }, 20)).provider).toBe("local");
  });
});

describe("local cold start", () => {
  const psJson = (names: string[]) => new Response(JSON.stringify({ models: names.map((n) => ({ name: n, model: n })) }), { status: 200 });
  const ask = async (e: Record<string, string>, ps: () => Response | Promise<Response>, chatDelayMs = 0) => {
    const cfgs = providerConfigs(env({ ...LOCAL, ...e }));
    const fetchImpl = vi.fn(async (url: string) => (url.endsWith("/api/ps") ? ps() : sse(["hi"], chatDelayMs)));
    const result = streamCompletion(messages, { order: ["local"], configs: cfgs, fetchImpl: fetchImpl as unknown as typeof fetch });
    return { result, fetchImpl };
  };

  it("sends keep_alive in the local request body, from LOCAL_LLM_KEEP_ALIVE (default 30m)", async () => {
    for (const [e, expected] of [[{}, "30m"], [{ LOCAL_LLM_KEEP_ALIVE: "2h" }, "2h"]] as const) {
      const { result, fetchImpl } = await ask(e, () => psJson(["qwen2.5:7b"]));
      await result;
      expect(JSON.parse(chatCalls(fetchImpl)[0][1].body as string)).toMatchObject({ keep_alive: expected });
    }
  });

  it("does not send keep_alive to the cloud providers", async () => {
    const fetchImpl = vi.fn(async () => sse(["x"]));
    await streamCompletion(messages, { order: ["groq"], configs, fetchImpl });
    expect(JSON.parse((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).not.toHaveProperty("keep_alive");
  });

  it("defaults the cold budget to 30 s and reads LOCAL_LLM_COLD_FIRST_TOKEN_MS", () => {
    expect(providerConfigs(env(LOCAL)).local.coldFirstTokenMs).toBe(30_000);
    expect(providerConfigs(env({ ...LOCAL, LOCAL_LLM_COLD_FIRST_TOKEN_MS: "45000" })).local.coldFirstTokenMs).toBe(45_000);
    expect(providerConfigs(env({ ...LOCAL, LOCAL_LLM_COLD_FIRST_TOKEN_MS: "soon" })).local.coldFirstTokenMs).toBe(30_000);
  });

  it("asks the server what is loaded at the host root, not under /v1", async () => {
    const { result, fetchImpl } = await ask({}, () => psJson(["qwen2.5:7b"]));
    await result;
    expect(String(fetchImpl.mock.calls[0][0])).toBe("http://127.0.0.1:11434/api/ps");
  });

  it("gives the longer of the two budgets while the model is not loaded, and the normal one when it is", async () => {
    // Normal 50 ms, cold 1 s: a first token after 200 ms misses the first and makes the second.
    const e = { LOCAL_LLM_FIRST_TOKEN_MS: "50", LOCAL_LLM_COLD_FIRST_TOKEN_MS: "1000" };
    const cold = await ask(e, () => psJson(["llama3:8b"]), 200);
    expect((await cold.result).provider).toBe("local");
    resetLocalLoadedCache();
    const warm = await ask(e, () => psJson(["qwen2.5:7b"]), 200);
    await expect(warm.result).rejects.toThrow(/local: no first token in 50 ms/);
    resetLocalLoadedCache();
    // ":latest" is the same model.
    const latest = await ask({ ...e, LOCAL_LLM_MODEL: "qwen2.5" }, () => psJson(["qwen2.5:latest"]), 200);
    await expect(latest.result).rejects.toThrow(/no first token in 50 ms/);
  });

  it("never gives a cold model less than the normal budget", async () => {
    // Cold set below LOCAL_LLM_FIRST_TOKEN_MS: the larger wins.
    const { result } = await ask({ LOCAL_LLM_FIRST_TOKEN_MS: "5000", LOCAL_LLM_COLD_FIRST_TOKEN_MS: "20" }, () => psJson([]), 150);
    expect((await result).provider).toBe("local");
  });

  it("gives the long budget to a model that is not loaded, so the first reply after an unload is not dropped", async () => {
    const { result } = await ask({ LOCAL_LLM_COLD_FIRST_TOKEN_MS: "20000" }, () => psJson([]), 150);
    expect((await result).provider).toBe("local");
  });

  it("uses the normal budget when the server cannot say (no /api/ps, junk or a refused connection)", async () => {
    const e = { LOCAL_LLM_FIRST_TOKEN_MS: "50", LOCAL_LLM_COLD_FIRST_TOKEN_MS: "1000" };
    const answers: (() => Response | Promise<Response>)[] = [
      () => new Response("not found", { status: 404 }),
      () => new Response("<html>", { status: 200 }),
      () => {
        throw new TypeError("fetch failed");
      },
    ];
    for (const ps of answers) {
      resetLocalLoadedCache();
      const { result } = await ask(e, ps, 200);
      await expect(result).rejects.toThrow(/no first token in 50 ms/);
    }
  });

  describe("remembering what the server said", () => {
    afterEach(() => vi.useRealTimers());
    const psCalls = (fetchImpl: { mock: { calls: unknown[][] } }) => fetchImpl.mock.calls.filter(([u]) => String(u).endsWith("/api/ps")).length;

    it("asks once for replies within 30 s, and again after 30 s", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      const cfgs = providerConfigs(env(LOCAL));
      const fetchImpl = vi.fn(async (url: string) => (url.endsWith("/api/ps") ? psJson(["qwen2.5:7b"]) : sse(["hi"])));
      const reply = () => streamCompletion(messages, { order: ["local"], configs: cfgs, fetchImpl: fetchImpl as unknown as typeof fetch });
      await reply();
      vi.setSystemTime(Date.now() + 29_000);
      await reply();
      expect(psCalls(fetchImpl)).toBe(1);
      vi.setSystemTime(Date.now() + 2_000);
      await reply();
      expect(psCalls(fetchImpl)).toBe(2);
    });

    it("a reply from the model says it is loaded, so the next reply is not given the long budget", async () => {
      const cfgs = providerConfigs(env({ ...LOCAL, LOCAL_LLM_FIRST_TOKEN_MS: "50", LOCAL_LLM_COLD_FIRST_TOKEN_MS: "1000" }));
      const fetchImpl = vi.fn(async (url: string) => (url.endsWith("/api/ps") ? psJson([]) : sse(["hi"], 200)));
      const reply = () => streamCompletion(messages, { order: ["local"], configs: cfgs, fetchImpl: fetchImpl as unknown as typeof fetch });
      expect((await reply()).provider).toBe("local");
      await expect(reply()).rejects.toThrow(/no first token in 50 ms/);
      expect(psCalls(fetchImpl)).toBe(1);
    });

    it("forgets the answer when a local request fails or times out, so the next one asks again", async () => {
      for (const failure of ["refused", "slow", "http"] as const) {
        resetLocalLoadedCache();
        const cfgs = providerConfigs(env({ ...LOCAL, LOCAL_LLM_FIRST_TOKEN_MS: "40", LOCAL_LLM_COLD_FIRST_TOKEN_MS: "40" }));
        const fetchImpl = vi.fn(async (url: string) => {
          if (url.endsWith("/api/ps")) return psJson(["qwen2.5:7b"]);
          if (failure === "refused") throw new TypeError("fetch failed");
          if (failure === "http") return new Response("busy", { status: 503 });
          return sse(["late"], 300);
        });
        const reply = () => streamCompletion(messages, { order: ["local"], configs: cfgs, fetchImpl: fetchImpl as unknown as typeof fetch });
        await expect(reply()).rejects.toBeInstanceOf(AllProvidersFailedError);
        await expect(reply()).rejects.toBeInstanceOf(AllProvidersFailedError);
        expect(psCalls(fetchImpl), failure).toBe(2);
      }
    });
  });

  it("does not ask the cloud providers what is loaded", async () => {
    const fetchImpl = vi.fn(async () => sse(["x"]));
    await streamCompletion(messages, { order: ["groq"], configs, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

// @vitest-environment node
import { MockLanguageModelV4 } from "ai/test";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AllProvidersFailedError, createCooldown, providerConfigs } from "@/lib/server/providers";
import { catalog, compatibleOrder, completeText, logRoute, rankedFor, routeHints } from "./index";
import type { ModelEntry } from "./types";

const mockModel = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("./models", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./models")>()),
  languageModel: () => mockModel.current,
}));

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
const LOCAL = { LOCAL_LLM_URL: "http://127.0.0.1:11434/v1", LOCAL_LLM_MODEL: "qwen2.5:7b" };
const messages = [{ role: "user" as const, content: "hi" }];

function sse(parts: string[]): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const p of parts) c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`));
      c.enqueue(enc.encode("data: [DONE]\n\n"));
      c.close();
    },
  });
  return new Response(body, { status: 200 });
}

function replying(text: string) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text" as const, text }],
      finishReason: { unified: "stop" as const, raw: undefined },
      usage: { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } },
      warnings: [],
    }),
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("routeHints", () => {
  it("turns private mode on from ROUTER_PRIVATE_MODE=1 and keeps the caller's hints", () => {
    expect(routeHints(env({}), { health: true })).toEqual({ health: true, privateMode: false });
    expect(routeHints(env({ ROUTER_PRIVATE_MODE: "1" }), { lowEnergy: true })).toEqual({ lowEnergy: true, privateMode: true });
    expect(routeHints(env({ ROUTER_PRIVATE_MODE: "0" })).privateMode).toBe(false);
  });
});

describe("rankedFor and compatibleOrder", () => {
  it("with local, groq and cloudflare gives today's order", () => {
    const e = env({ ...LOCAL, GROQ_API_KEY: "g", CLOUDFLARE_API_TOKEN: "c", CLOUDFLARE_ACCOUNT_ID: "acc" });
    expect(compatibleOrder(rankedFor("reply.fast", e, createCooldown()))).toEqual(["local", "groq", "cloudflare"]);
  });

  it("ROUTER_PRIVATE_MODE=1 leaves only the local model, and none when there is no local server", () => {
    const cloud = { GROQ_API_KEY: "g", ANTHROPIC_API_KEY: "a" };
    expect(compatibleOrder(rankedFor("reply.fast", env({ ...LOCAL, ...cloud, ROUTER_PRIVATE_MODE: "1" }), createCooldown()))).toEqual(["local"]);
    expect(rankedFor("reply.fast", env({ ...cloud, ROUTER_PRIVATE_MODE: "1" }), createCooldown())).toEqual([]);
  });

  it("leaves out models that are not OpenAI-compatible", () => {
    const entries = rankedFor("reply.careful", env({ ...LOCAL, ANTHROPIC_API_KEY: "a" }), createCooldown());
    expect(entries.map((x) => x.provider)).toEqual(["local", "anthropic"]);
    expect(compatibleOrder(entries)).toEqual(["local"]);
  });
});

describe("completeText", () => {
  const configs = providerConfigs(env({ ...LOCAL, GROQ_API_KEY: "g" }));

  it("reads the whole answer from the first model that answers", async () => {
    const entries = rankedFor("notes.extract", env({ ...LOCAL, GROQ_API_KEY: "g" }), createCooldown());
    const fetchImpl = vi.fn(async (url: string) => (url.endsWith("/api/ps") ? new Response("{}", { status: 404 }) : sse(["a", "b"])));
    const r = await completeText("notes.extract", messages, { entries, configs, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(r.text).toBe("ab");
    expect(r.entry.provider).toBe("local");
  });

  it("goes on to the next model when a stream is cut", async () => {
    const entries = rankedFor("notes.extract", env({ ...LOCAL, GROQ_API_KEY: "g" }), createCooldown());
    const cut = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "par" } }] })}\n\n`));
            c.error(new Error("connection reset"));
          },
        }),
        { status: 200 },
      );
    const fetchImpl = vi.fn(async (url: string) => (url.includes("11434") ? (url.endsWith("/api/ps") ? new Response("{}", { status: 404 }) : cut()) : sse(["whole"])));
    const r = await completeText("notes.extract", messages, { entries, configs, fetchImpl: fetchImpl as unknown as typeof fetch });
    expect(r).toMatchObject({ text: "whole", entry: { provider: "groq" } });
  });

  it("uses the AI SDK for a model that is not OpenAI-compatible", async () => {
    mockModel.current = replying("from claude");
    const e = env({ ANTHROPIC_API_KEY: "a" });
    const entries = rankedFor("agent.plan", e, createCooldown());
    const fetchImpl = vi.fn();
    const r = await completeText("agent.plan", messages, { entries, configs: providerConfigs(e), fetchImpl: fetchImpl as unknown as typeof fetch, env: e });
    expect(r).toMatchObject({ text: "from claude", entry: { id: "anthropic:claude-sonnet-5-5" } });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("falls back from a failing SDK model to a compatible one, in rank order", async () => {
    mockModel.current = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error("overloaded");
      },
    });
    const e = env({ ...LOCAL, ANTHROPIC_API_KEY: "a" });
    const entries = rankedFor("agent.plan", e, createCooldown());
    expect(entries[0].provider).toBe("anthropic");
    const fetchImpl = vi.fn(async (url: string) => (url.endsWith("/api/ps") ? new Response("{}", { status: 404 }) : sse(["local answer"])));
    const r = await completeText("agent.plan", messages, { entries, configs: providerConfigs(e), fetchImpl: fetchImpl as unknown as typeof fetch, env: e });
    expect(r).toMatchObject({ text: "local answer", entry: { provider: "local" } });
  });

  it("throws AllProvidersFailedError when nothing answers, or when there is nothing to try", async () => {
    const entries = rankedFor("notes.extract", env(LOCAL), createCooldown());
    const down = vi.fn(async () => new Response("down", { status: 503 }));
    await expect(completeText("notes.extract", messages, { entries, configs, fetchImpl: down as unknown as typeof fetch })).rejects.toBeInstanceOf(AllProvidersFailedError);
    await expect(completeText("notes.extract", messages, { entries: [], configs })).rejects.toThrow(/no model available/);
  });

  it("stops at once when the client has gone", async () => {
    const entries = rankedFor("notes.extract", env({ ...LOCAL, GROQ_API_KEY: "g" }), createCooldown());
    const gone = new AbortController();
    gone.abort();
    const fetchImpl = vi.fn();
    await expect(completeText("notes.extract", messages, { entries, configs, signal: gone.signal, fetchImpl: fetchImpl as unknown as typeof fetch })).rejects.toThrow(/client aborted/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("logRoute", () => {
  const entry = catalog(env(LOCAL))[0] as ModelEntry;

  it("writes one content-free line: task, model id, time and outcome", () => {
    vi.stubEnv("ROUTER_LOG", "1");
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    logRoute("reply.fast", entry, 123.4, "ok");
    logRoute("reply.fast", null, 9000, "fail");
    expect(write.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
      { route: "reply.fast", model: "local:qwen2.5:7b", ms: 123, outcome: "ok" },
      { route: "reply.fast", model: null, ms: 9000, outcome: "fail" },
    ]);
  });

  it("is quiet in tests unless asked", () => {
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    logRoute("reply.fast", entry, 1, "ok");
    expect(write).not.toHaveBeenCalled();
  });
});

describe("the light half", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const imports = (source: string) => [...source.matchAll(/(?:from|import)\s+["']([^"']+)["']/g)].map((m) => m[1]);

  it("does not import the AI SDK, the models or completeText, directly or through its own files", () => {
    for (const file of ["light.ts", "catalog.ts", "rank.ts", "compat.ts", "types.ts"]) {
      for (const spec of imports(read(file))) {
        expect(spec, `${file} imports ${spec}`).not.toMatch(/^ai$|^@ai-sdk\/|\.\/models$|\.\/complete$|\.\/index$|^@\/harness\/router$/);
      }
    }
  });

  it("is what /api/suggest imports", () => {
    const specs = imports(read("../../app/api/suggest/route.ts"));
    expect(specs).toContain("@/harness/router/light");
    expect(specs).not.toContain("@/harness/router");
  });
});

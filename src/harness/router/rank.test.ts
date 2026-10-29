// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createCooldown } from "@/lib/server/providers";
import { catalog } from "./catalog";
import { rank } from "./rank";
import type { ModelEntry } from "./types";

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
const LOCAL = { LOCAL_LLM_URL: "http://127.0.0.1:11434/v1", LOCAL_LLM_MODEL: "qwen2.5:7b" };
const CLOUD_FREE = { GROQ_API_KEY: "g", CLOUDFLARE_API_TOKEN: "c", CLOUDFLARE_ACCOUNT_ID: "acc" };
const ANTHROPIC = { ANTHROPIC_API_KEY: "a" };

const ids = (entries: ModelEntry[]) => entries.map((e) => e.provider + ":" + e.model);

function entry(over: Partial<ModelEntry> & Pick<ModelEntry, "id">): ModelEntry {
  return {
    provider: "groq",
    model: over.id,
    tasks: ["reply.fast", "reply.careful"],
    tools: true,
    vision: false,
    privacy: "cloud",
    quality: 3,
    cost: 0,
    firstTokenMs: 500,
    ...over,
  };
}

describe("catalog", () => {
  it("is empty with nothing configured", () => {
    expect(catalog(env({}))).toEqual([]);
  });

  it("has exactly the local entry when only LOCAL_LLM_URL is set", () => {
    const entries = catalog(env(LOCAL));
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ id: "local:qwen2.5:7b", provider: "local", model: "qwen2.5:7b", privacy: "device", cost: 0, tools: true, vision: false });
  });

  it("calls a local server on another machine local-network", () => {
    expect(catalog(env({ LOCAL_LLM_URL: "http://192.168.1.20:11434/v1" }))[0].privacy).toBe("local-network");
  });

  it("adds a local vision entry only when LOCAL_LLM_VISION_MODEL is set", () => {
    const entries = catalog(env({ ...LOCAL, LOCAL_LLM_VISION_MODEL: "qwen2.5vl:7b" }));
    expect(entries.map((e) => e.id)).toEqual(["local:qwen2.5:7b", "local:qwen2.5vl:7b"]);
    expect(entries[1]).toMatchObject({ vision: true, tasks: ["vision.read"] });
  });

  it("has groq and cloudflare as today, and nothing else", () => {
    expect(catalog(env(CLOUD_FREE)).map((e) => e.provider)).toEqual(["groq", "cloudflare"]);
  });

  it("adds two entries for an Anthropic key", () => {
    const entries = catalog(env(ANTHROPIC));
    expect(entries.map((e) => e.id)).toEqual(["anthropic:claude-sonnet-5-5", "anthropic:claude-haiku-5-5"]);
    expect(entries[0]).toMatchObject({ quality: 5, tasks: ["agent.plan", "agent.check", "vision.read", "reply.careful", "summarize"] });
    expect(entries[1]).toMatchObject({ quality: 4, tasks: ["reply.fast", "keywords.expand", "notes.extract"] });
  });

  it("adds OpenAI, Google and gateway entries only when their keys exist", () => {
    expect(catalog(env({ OPENAI_API_KEY: "o" })).map((e) => e.provider)).toEqual(["openai", "openai"]);
    expect(catalog(env({ GOOGLE_GENERATIVE_AI_API_KEY: "k" })).map((e) => e.provider)).toEqual(["google", "google"]);
    expect(catalog(env({ AI_GATEWAY_API_KEY: "k" })).map((e) => e.model)).toEqual(["anthropic/claude-sonnet-5-5", "anthropic/claude-haiku-5-5"]);
  });
});

describe("rank", () => {
  const cooldown = () => createCooldown();

  it("private mode keeps only entries that stay on the device or network", () => {
    const all = catalog(env({ ...LOCAL, ...CLOUD_FREE, ...ANTHROPIC }));
    expect(ids(rank("reply.fast", { privateMode: true }, all, cooldown()))).toEqual(["local:qwen2.5:7b"]);
    const lan = entry({ id: "lan", provider: "local", privacy: "local-network" });
    expect(rank("reply.fast", { privateMode: true }, [lan, ...all], cooldown()).map((e) => e.id)).toEqual(["local:qwen2.5:7b", "lan"]);
  });

  it("private mode with nothing local returns nothing", () => {
    expect(rank("reply.fast", { privateMode: true }, catalog(env({ ...CLOUD_FREE, ...ANTHROPIC })), cooldown())).toEqual([]);
  });

  it("needTools and needVision filter", () => {
    const entries = [
      entry({ id: "a", tools: false, vision: true }),
      entry({ id: "b", tools: true, vision: false }),
      entry({ id: "c", tools: true, vision: true }),
    ];
    expect(rank("reply.fast", { needTools: true }, entries, cooldown()).map((e) => e.id).sort()).toEqual(["b", "c"]);
    expect(rank("reply.fast", { needVision: true }, entries, cooldown()).map((e) => e.id).sort()).toEqual(["a", "c"]);
    expect(rank("reply.fast", { needTools: true, needVision: true }, entries, cooldown()).map((e) => e.id)).toEqual(["c"]);
  });

  it("only returns entries that list the task", () => {
    const all = catalog(env({ ...LOCAL, ...ANTHROPIC }));
    expect(ids(rank("vision.read", {}, all, cooldown()))).toEqual(["anthropic:claude-sonnet-5-5"]);
  });

  it("reply.fast puts the lower first-token time first among equals", () => {
    const entries = [entry({ id: "slow", firstTokenMs: 900 }), entry({ id: "fast", firstTokenMs: 200 }), entry({ id: "mid", firstTokenMs: 500 })];
    expect(rank("reply.fast", {}, entries, cooldown()).map((e) => e.id)).toEqual(["fast", "mid", "slow"]);
  });

  it("lowEnergy prefers speed without changing what is allowed", () => {
    const entries = [
      entry({ id: "strong", quality: 5, firstTokenMs: 1200 }),
      entry({ id: "quick", quality: 3, firstTokenMs: 300 }),
    ];
    expect(rank("reply.careful", {}, entries, cooldown()).map((e) => e.id)).toEqual(["strong", "quick"]);
    const tired = rank("reply.careful", { lowEnergy: true }, entries, cooldown());
    expect(tired.map((e) => e.id)).toEqual(["quick", "strong"]);
  });

  it("health on reply.careful puts the higher quality first", () => {
    const entries = [
      entry({ id: "local", provider: "local", privacy: "device", quality: 2, firstTokenMs: 300 }),
      entry({ id: "cloud", quality: 5, firstTokenMs: 1200 }),
    ];
    expect(rank("reply.careful", {}, entries, cooldown()).map((e) => e.id)).toEqual(["local", "cloud"]);
    expect(rank("reply.careful", { health: true }, entries, cooldown()).map((e) => e.id)).toEqual(["cloud", "local"]);
    // Tired and unwell: the health message still gets the best answer.
    expect(rank("reply.careful", { health: true, lowEnergy: true }, entries, cooldown()).map((e) => e.id)).toEqual(["cloud", "local"]);
  });

  it("agent tasks take the strongest model first", () => {
    const all = catalog(env({ ...LOCAL, ...CLOUD_FREE, ...ANTHROPIC }));
    expect(ids(rank("agent.plan", {}, all, cooldown()))[0]).toBe("anthropic:claude-sonnet-5-5");
  });

  it("entries in cooldown go last and are not removed", () => {
    const all = catalog(env({ ...LOCAL, ...CLOUD_FREE }));
    const cool = createCooldown();
    cool.block("local", 60_000);
    expect(ids(rank("reply.fast", {}, all, cool))).toEqual(["groq:qwen/qwen3.8-27b", "cloudflare:@cf/meta/llama-3.3-70b-instruct-fp8-fast", "local:qwen2.5:7b"]);
  });

  it("with only local, groq and cloudflare the order is today's: local, groq, cloudflare", () => {
    const all = catalog(env({ ...CLOUD_FREE, ...LOCAL }));
    for (const task of ["reply.fast", "reply.careful", "notes.extract"] as const) {
      expect(rank(task, {}, all, cooldown()).map((e) => e.provider), task).toEqual(["local", "groq", "cloudflare"]);
    }
  });

  it("does not change the list it is given", () => {
    const all = catalog(env({ ...LOCAL, ...CLOUD_FREE }));
    const before = all.map((e) => e.id);
    rank("reply.fast", {}, all, cooldown());
    expect(all.map((e) => e.id)).toEqual(before);
  });
});

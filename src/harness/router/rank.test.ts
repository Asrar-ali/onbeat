// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createCooldown } from "@/lib/server/providers";
import { catalog, localPrivacy } from "./catalog";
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

  it("calls a local server on another machine local-network, and only on the person's own network", () => {
    const privacy = (url: string) => catalog(env({ LOCAL_LLM_URL: url }))[0].privacy;
    expect(privacy("http://192.168.1.20:11434/v1")).toBe("local-network");
    expect(privacy("https://llm.example.com/v1")).toBe("cloud");
    expect(privacy("https://abc-123.trycloudflare.com/v1")).toBe("cloud");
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

describe("localPrivacy", () => {
  it("keeps loopback on the device", () => {
    for (const url of ["http://localhost:11434/v1", "http://127.0.0.1:11434/v1", "http://127.1.2.3/v1", "http://[::1]:11434/v1", "http://ollama.localhost/v1"]) {
      expect(localPrivacy(url), url).toBe("device");
    }
  });

  it("calls private, link-local, .local, .lan and single-label hosts local-network", () => {
    for (const url of [
      "http://10.0.0.5/v1",
      "http://172.16.0.1/v1",
      "http://172.31.255.254/v1",
      "http://192.168.0.10:11434/v1",
      "http://169.254.10.20/v1",
      "http://[fe80::1]/v1",
      "http://[fd12:3456::1]/v1",
      "http://mac-mini.local:11434/v1",
      "http://nas.lan/v1",
      "http://nas:11434/v1",
    ]) {
      expect(localPrivacy(url), url).toBe("local-network");
    }
  });

  it("calls everything else cloud: public hosts and addresses, tunnels, and what can't be read", () => {
    for (const url of [
      "https://example.com/v1",
      "https://my-tunnel.ngrok.app/v1",
      "http://8.8.8.8/v1",
      "http://172.15.0.1/v1",
      "http://172.32.0.1/v1",
      "http://192.169.0.1/v1",
      "http://100.100.1.1/v1",
      "http://[2001:db8::1]/v1",
      "http://notlocal.localhost.example.com/v1",
      "not a url",
    ]) {
      expect(localPrivacy(url), url).toBe("cloud");
    }
  });

  it("keeps a tunnelled local server out of private mode", () => {
    const all = catalog(env({ LOCAL_LLM_URL: "https://my-tunnel.ngrok.app/v1", GROQ_API_KEY: "g" }));
    expect(rank("reply.fast", { privateMode: true }, all, createCooldown())).toEqual([]);
  });
});

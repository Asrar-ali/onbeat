// @vitest-environment node
import { describe, expect, it } from "vitest";
import { catalog } from "./catalog";
import { languageModel } from "./models";

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;

describe("languageModel", () => {
  it("makes an AI SDK model for every kind of catalog entry", () => {
    const e = env({
      LOCAL_LLM_URL: "http://127.0.0.1:11434/v1",
      GROQ_API_KEY: "g",
      CLOUDFLARE_API_TOKEN: "c",
      CLOUDFLARE_ACCOUNT_ID: "acc",
      ANTHROPIC_API_KEY: "a",
      OPENAI_API_KEY: "o",
      GOOGLE_GENERATIVE_AI_API_KEY: "k",
      AI_GATEWAY_API_KEY: "w",
    });
    const entries = catalog(e);
    expect(new Set(entries.map((x) => x.provider))).toEqual(new Set(["local", "groq", "cloudflare", "anthropic", "openai", "google", "gateway"]));
    for (const entry of entries) {
      const model = languageModel(entry, e) as unknown as { modelId: string; provider: string };
      expect(model.modelId, entry.id).toBe(entry.model);
    }
  });

  it("points the local model at LOCAL_LLM_URL", () => {
    const e = env({ LOCAL_LLM_URL: "http://127.0.0.1:11434/v1/" });
    const model = languageModel(catalog(e)[0], e) as unknown as { config: { url: (o: { path: string }) => string } };
    expect(model.config.url({ path: "/chat/completions" })).toBe("http://127.0.0.1:11434/v1/chat/completions");
  });
});

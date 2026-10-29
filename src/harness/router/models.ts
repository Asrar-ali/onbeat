import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createGateway, type LanguageModel } from "ai";
import { providerConfigs } from "@/lib/server/providers";
import type { ModelEntry } from "./types";

/** The three providers that speak the OpenAI chat format and have a streaming fast path in providers.ts. */
export const COMPATIBLE_PROVIDERS = ["local", "groq", "cloudflare"] as const;
export type CompatibleProvider = (typeof COMPATIBLE_PROVIDERS)[number];

export function isCompatible(entry: ModelEntry): entry is ModelEntry & { provider: CompatibleProvider } {
  return (COMPATIBLE_PROVIDERS as readonly string[]).includes(entry.provider);
}

/** The AI SDK model for a catalog entry, made with the keys in `env`. */
export function languageModel(entry: ModelEntry, env: NodeJS.ProcessEnv = process.env): LanguageModel {
  switch (entry.provider) {
    case "anthropic":
      return createAnthropic({ apiKey: env.ANTHROPIC_API_KEY })(entry.model);
    case "openai":
      return createOpenAI({ apiKey: env.OPENAI_API_KEY })(entry.model);
    case "google":
      return createGoogleGenerativeAI({ apiKey: env.GOOGLE_GENERATIVE_AI_API_KEY })(entry.model);
    case "gateway":
      return createGateway({ apiKey: env.AI_GATEWAY_API_KEY })(entry.model);
    case "local":
    case "groq":
    case "cloudflare": {
      const cfg = providerConfigs(env)[entry.provider];
      return createOpenAICompatible({
        name: entry.provider,
        baseURL: cfg.url.replace(/\/chat\/completions$/, ""),
        apiKey: cfg.apiKey,
      }).chatModel(entry.model);
    }
  }
}

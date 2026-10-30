import type { ModelEntry } from "./types";

/** The three providers that speak the OpenAI chat format and have a streaming fast path in providers.ts. */
export const COMPATIBLE_PROVIDERS = ["local", "groq", "cloudflare"] as const;
export type CompatibleProvider = (typeof COMPATIBLE_PROVIDERS)[number];

export function isCompatible(entry: ModelEntry): entry is ModelEntry & { provider: CompatibleProvider } {
  return (COMPATIBLE_PROVIDERS as readonly string[]).includes(entry.provider);
}

/**
 * The router's light half: the catalog, the ranking and the small helpers every route needs. It does
 * not import the AI SDK or any cloud provider package, so a route that only streams (/api/suggest)
 * stays small. The models themselves (`languageModel`) and `completeText` are in index.ts.
 */
import type { ProviderCooldown, ProviderId } from "@/lib/server/providers";
import { catalog } from "./catalog";
import { isCompatible } from "./compat";
import { rank } from "./rank";
import type { ModelEntry, RouteHints, RouterTask } from "./types";

export { catalog } from "./catalog";
export { isCompatible } from "./compat";
export { rank } from "./rank";
export type { ModelEntry, Privacy, RouteHints, RouterTask } from "./types";

/**
 * Notes one routing decision: which task, which model, how long it took, and whether it worked.
 * It never holds a prompt, a reply or any text from the person. In tests it stays quiet unless
 * ROUTER_LOG=1.
 */
export function logRoute(task: RouterTask, entry: ModelEntry | null, ms: number, outcome: "ok" | "fallback" | "fail"): void {
  if (process.env.NODE_ENV === "test" && process.env.ROUTER_LOG !== "1") return;
  process.stdout.write(`${JSON.stringify({ route: task, model: entry?.id ?? null, ms: Math.round(ms), outcome })}\n`);
}

/** The hints for a request: what the caller knows, plus private mode when ROUTER_PRIVATE_MODE=1. */
export function routeHints(env: NodeJS.ProcessEnv = process.env, extra: RouteHints = {}): RouteHints {
  return { ...extra, privateMode: extra.privateMode || env.ROUTER_PRIVATE_MODE === "1" };
}

/** The models to try for `task`, best first, given what is configured in `env` and what is cooling down. */
export function rankedFor(task: RouterTask, env: NodeJS.ProcessEnv, cooldown: ProviderCooldown, extra: RouteHints = {}): ModelEntry[] {
  return rank(task, routeHints(env, extra), catalog(env), cooldown);
}

/** The ranked models that streamCompletion can use (OpenAI-compatible ones), as provider ids in rank order. */
export function compatibleOrder(entries: ModelEntry[]): ProviderId[] {
  const order: ProviderId[] = [];
  for (const e of entries) if (isCompatible(e) && !order.includes(e.provider)) order.push(e.provider);
  return order;
}

/** Catalog entries for a plain list of provider ids, in that order, for callers that only know a provider order. */
export function entriesForOrder(order: ProviderId[], configs: Record<ProviderId, { model: string }>): ModelEntry[] {
  return order.map((provider) => ({
    id: `${provider}:${configs[provider].model}`,
    provider,
    model: configs[provider].model,
    tasks: ["reply.fast", "reply.careful", "keywords.expand", "agent.plan", "agent.check", "summarize", "notes.extract"],
    tools: provider !== "cloudflare",
    vision: false,
    privacy: provider === "local" ? "device" : "cloud",
    quality: provider === "local" ? 2 : 3,
    cost: 0,
    firstTokenMs: provider === "local" ? 600 : provider === "groq" ? 400 : 700,
  }));
}


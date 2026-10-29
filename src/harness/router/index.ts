import { APICallError, generateText } from "ai";
import type { ChatMessage } from "@/lib/suggest/prompt";
import {
  AllProvidersFailedError,
  retryAfterMs,
  streamCompletion,
  type ProviderCooldown,
  type ProviderId,
  type StreamOptions,
} from "@/lib/server/providers";
import { catalog } from "./catalog";
import { isCompatible, languageModel } from "./models";
import { rank } from "./rank";
import type { ModelEntry, RouteHints, RouterTask } from "./types";

export { catalog } from "./catalog";
export { languageModel } from "./models";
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

export type CompleteOptions = Pick<
  StreamOptions,
  "configs" | "fetchImpl" | "signal" | "cooldown" | "deadModels" | "firstTokenTimeoutMs" | "idleTimeoutMs" | "maxTokens" | "temperature"
> & {
  /** The models to try, best first (from rank). */
  entries: ModelEntry[];
  env?: NodeJS.ProcessEnv;
  /** How long a model that is not streamed (everything but local, Groq and Cloudflare) gets to finish. */
  sdkTimeoutMs?: number;
};

const SDK_TIMEOUT_MS = 30_000;

async function collect(deltas: AsyncGenerator<string>): Promise<string> {
  let text = "";
  for await (const delta of deltas) text += delta;
  return text;
}

/**
 * One whole answer for a job that reads the full text before using it (notes, the chat assistant).
 * Tries each ranked model in turn: local, Groq and Cloudflare through the streaming fast path, the
 * others through the AI SDK. A model that fails, or whose stream is cut, is followed by the next one.
 */
export async function completeText(task: RouterTask, messages: ChatMessage[], opts: CompleteOptions): Promise<{ entry: ModelEntry; text: string }> {
  const started = Date.now();
  const failures: string[] = [];
  const env = opts.env ?? process.env;
  const queue = [...opts.entries];
  let attempts = 0;

  while (queue.length > 0 && !opts.signal?.aborted) {
    const entry = queue[0];
    const before = queue.length;
    try {
      let text: string;
      let used = entry;
      if (isCompatible(entry)) {
        // Neighbouring OpenAI-compatible models go to the streaming fast path together, which tries them in order.
        const run: (ModelEntry & { provider: ProviderId })[] = [];
        for (const e of queue) {
          if (!isCompatible(e)) break;
          run.push(e);
        }
        let result: Awaited<ReturnType<typeof streamCompletion>>;
        try {
          result = await streamCompletion(messages, { ...opts, order: run.map((e) => e.provider) });
        } catch (err) {
          // None of them answered.
          queue.splice(0, run.length);
          attempts += run.length;
          throw err;
        }
        used = run.find((e) => e.provider === result.provider) ?? entry;
        const usedAt = queue.indexOf(used);
        // Whatever happens to this answer, the models up to the one that gave it have had their turn.
        queue.splice(0, usedAt + 1);
        attempts += usedAt + 1;
        text = await collect(result.deltas);
      } else {
        queue.shift();
        attempts++;
        if (opts.cooldown?.isCooling(entry.provider)) throw new Error("cooling down");
        const timeout = AbortSignal.timeout(opts.sdkTimeoutMs ?? SDK_TIMEOUT_MS);
        const result = await generateText({
          model: languageModel(entry, env),
          messages,
          maxOutputTokens: opts.maxTokens,
          temperature: opts.temperature,
          maxRetries: 0,
          abortSignal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
        });
        text = result.text;
        if (!text) throw new Error("empty answer");
      }
      logRoute(task, used, Date.now() - started, attempts === 1 ? "ok" : "fallback");
      return { entry: used, text };
    } catch (err) {
      // Whatever went wrong, this model has had its turn.
      if (queue.length === before) queue.shift();
      if (opts.signal?.aborted) break;
      if (err instanceof APICallError && err.statusCode === 429) {
        opts.cooldown?.block(entry.provider, retryAfterMs(err.responseHeaders?.["retry-after"] ?? null));
      }
      // Messages only: a provider's error text can echo the request, so nothing of it is kept beyond this call.
      failures.push(err instanceof Error ? err.message : "failed");
    }
  }

  logRoute(task, null, Date.now() - started, "fail");
  throw new AllProvidersFailedError(opts.signal?.aborted ? "client aborted" : failures.join("; ") || "no model available");
}

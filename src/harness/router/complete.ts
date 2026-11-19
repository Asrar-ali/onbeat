import { APICallError, generateText } from "ai";
import type { ChatMessage } from "@/lib/suggest/prompt";
import { AllProvidersFailedError, classifyRateLimit, streamCompletion, worseLimit, type Limit, type ProviderId, type StreamOptions } from "@/lib/server/providers";
import { isCompatible } from "./compat";
import { logRoute } from "./light";
import { languageModel } from "./models";
import type { ModelEntry, RouterTask } from "./types";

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
  let limit: Limit | undefined;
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
          if (err instanceof AllProvidersFailedError) limit = worseLimit(limit, err.limit);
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
        if (opts.cooldown?.isCooling(entry.provider)) {
          limit = worseLimit(limit, opts.cooldown.limit?.(entry.provider) ?? undefined);
          throw new Error("cooling down");
        }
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
        const found = classifyRateLimit(err.responseHeaders?.["retry-after"] ?? null, err.responseBody ?? err.message);
        opts.cooldown?.block(entry.provider, found.retryAfterMs, found.kind);
        limit = worseLimit(limit, found);
      }
      // Messages only: a provider's error text can echo the request, so nothing of it is kept beyond this call.
      failures.push(err instanceof Error ? err.message : "failed");
    }
  }

  logRoute(task, null, Date.now() - started, "fail");
  throw new AllProvidersFailedError(opts.signal?.aborted ? "client aborted" : failures.join("; ") || "no model available", limit);
}

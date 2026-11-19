import type { ChatMessage } from "@/lib/suggest/prompt";
import { contentDelta, readSSEData } from "./sse";

export type ProviderId = "groq" | "cloudflare" | "local";

export interface ProviderConfig {
  id: ProviderId;
  url: string;
  model: string;
  apiKey: string | undefined;
  /** Provider-specific request fields. */
  extraBody: Record<string, unknown>;
  /** This provider's own first-token budget in ms (LOCAL_LLM_FIRST_TOKEN_MS), which wins over StreamOptions.firstTokenTimeoutMs. */
  firstTokenMs?: number;
  /**
   * Local only: the first-token budget while the server says the model is not loaded (it is being read
   * from disk, which takes far longer than a warm answer). LOCAL_LLM_COLD_FIRST_TOKEN_MS, 30 s by default.
   */
  coldFirstTokenMs?: number;
  /** Local only: Ollama's "what is loaded" endpoint, at the host root while the chat URL ends in /v1. */
  psUrl?: string;
  /** Groq only: a second model (GROQ_FALLBACK_MODEL) tried when the main one is rate limited. Each Groq model has its own quota. */
  fallbackModel?: string;
}

/** A local model is slower to its first token than Groq (it may also be loading), so it gets longer by default. */
export const LOCAL_FIRST_TOKEN_MS = 8000;

/** How long a model that is not loaded gets to produce its first token, unless LOCAL_LLM_COLD_FIRST_TOKEN_MS says otherwise. */
export const LOCAL_COLD_FIRST_TOKEN_MS = 30_000;

/** How long the local model stays in memory after its last request, unless LOCAL_LLM_KEEP_ALIVE says otherwise. */
export const LOCAL_KEEP_ALIVE = "30m";

/** An Ollama endpoint ("ps", "generate") for a server whose OpenAI-compatible chat URL is `base` (…/v1): they sit at the host root, not under /v1. */
export function ollamaUrl(base: string | undefined, endpoint: "ps" | "generate"): string | undefined {
  if (!base) return undefined;
  try {
    return new URL(`../api/${endpoint}`, `${base.replace(/\/+$/, "")}/`).toString();
  } catch {
    return undefined;
  }
}

/**
 * Request fields that turn reasoning off, or as low as the model allows, so the
 * first token arrives quickly. gpt-oss models reject "none"; Qwen accepts it.
 */
export function groqExtraBody(model: string): Record<string, unknown> {
  return model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : { reasoning_effort: "none" };
}

export function providerConfigs(env: NodeJS.ProcessEnv = process.env): Record<ProviderId, ProviderConfig> {
  const groqModel = env.GROQ_MODEL ?? "qwen/qwen3.8-27b";
  const localUrl = env.LOCAL_LLM_URL?.trim().replace(/\/+$/, "");
  const localBudget = Number(env.LOCAL_LLM_FIRST_TOKEN_MS);
  const coldBudget = Number(env.LOCAL_LLM_COLD_FIRST_TOKEN_MS);
  return {
    // An OpenAI-compatible server on this machine or network (Ollama, llama.cpp, LM Studio, vLLM).
    // Plain OpenAI request shape: no Groq-only fields such as reasoning_effort.
    local: {
      id: "local",
      url: `${localUrl ?? ""}/chat/completions`,
      model: env.LOCAL_LLM_MODEL ?? "qwen2.5:7b",
      // Local servers take any key; the placeholder only marks the provider as configured.
      apiKey: localUrl ? (env.LOCAL_LLM_API_KEY || "local") : undefined,
      // keep_alive asks an Ollama server to keep the model in memory; other servers ignore it.
      extraBody: { keep_alive: env.LOCAL_LLM_KEEP_ALIVE?.trim() || LOCAL_KEEP_ALIVE },
      firstTokenMs: Number.isFinite(localBudget) && localBudget > 0 ? localBudget : undefined,
      coldFirstTokenMs: Number.isFinite(coldBudget) && coldBudget > 0 ? coldBudget : LOCAL_COLD_FIRST_TOKEN_MS,
      psUrl: ollamaUrl(localUrl, "ps"),
    },
    groq: {
      id: "groq",
      url: "https://api.groq.com/openai/v1/chat/completions",
      model: groqModel,
      apiKey: env.GROQ_API_KEY,
      extraBody: groqExtraBody(groqModel),
      fallbackModel: env.GROQ_FALLBACK_MODEL?.trim() || undefined,
    },
    cloudflare: {
      id: "cloudflare",
      url: `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID ?? ""}/ai/v1/chat/completions`,
      model: env.CLOUDFLARE_MODEL ?? "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      // Without an account id the URL is unusable, so treat the provider as unconfigured.
      apiKey: env.CLOUDFLARE_ACCOUNT_ID ? env.CLOUDFLARE_API_TOKEN : undefined,
      // Qwen 3.8 on Workers AI can't switch its thinking off (reasoning_effort only accepts
      // xhigh/medium/low, never "none") and consistently misses the 1500 ms first-token
      // budget. Llama 3.3 70B (fast) answers in about 0.4-0.8 s with no extra body needed,
      // so it is the backup model. It occasionally truncates one of the 3 reply lines with
      // a dangling `"notes":` field (also happens with max_tokens raised to 600, confirmed
      // in the task report's live smoke test), so the backup can return fewer than 3 valid
      // replies; the client already drops invalid lines (Task 7/9) and the spec allows
      // showing fewer replies rather than filling the gap.
      extraBody: {},
    },
  };
}

/**
 * The order to try providers in. The local one goes first when it is configured (it needs no
 * network and costs nothing); the cloud ones follow as the backup. `prefer` puts the other
 * cloud provider first, for a retry after the first one's answer was unusable.
 */
export function providerOrder(configs: Record<ProviderId, ProviderConfig>, prefer?: "groq" | "cloudflare"): ProviderId[] {
  const cloud: ProviderId[] = prefer === "cloudflare" ? ["cloudflare", "groq"] : ["groq", "cloudflare"];
  if (!configs.local.apiKey) return cloud;
  return prefer === "cloudflare" ? [...cloud, "local"] : ["local", ...cloud];
}

/**
 * Why a provider turned us away: `minute` is a per-minute (or per-second) limit that clears soon,
 * `daily` is the day's allowance used up, which does not clear until later today.
 */
export type LimitKind = "minute" | "daily";

export interface Limit {
  kind: LimitKind;
  /** How long until it is worth asking again. */
  retryAfterMs: number;
}

/** The daily limit outranks a minute one; of two alike, the longer wait wins. */
export function worseLimit(a: Limit | undefined, b: Limit | undefined): Limit | undefined {
  if (!a || !b) return a ?? b;
  if (a.kind !== b.kind) return a.kind === "daily" ? a : b;
  return a.retryAfterMs >= b.retryAfterMs ? a : b;
}

export class AllProvidersFailedError extends Error {
  /** Set when a provider's rate limit is (part of) why nothing answered. */
  readonly limit?: Limit;
  constructor(details: string, limit?: Limit) {
    super(`All providers failed: ${details}`);
    this.name = "AllProvidersFailedError";
    this.limit = limit;
  }
}

export interface ProviderCooldown {
  /** True while a provider that answered 429 (or, for the local one, timed out or refused) should be skipped. */
  isCooling(id: string): boolean;
  block(id: string, ms: number, kind?: LimitKind): void;
  /** What a cooling provider is waiting out, or null when it is not cooling. */
  limit?(id: string): Limit | null;
}

/** Every cooldown made with the real clock, so the health page can ask whether a provider is cooling in any route. Held on globalThis so bundles of one server share it. */
const TRACKED = Symbol.for("onbeat.cooldowns");
function tracked(): Set<ProviderCooldown> {
  const g = globalThis as unknown as Record<symbol, Set<ProviderCooldown> | undefined>;
  return (g[TRACKED] ??= new Set());
}

export function createCooldown(now?: () => number): ProviderCooldown {
  const clock = now ?? Date.now;
  const until = new Map<string, number>();
  const kinds = new Map<string, LimitKind>();
  const cooldown: ProviderCooldown = {
    isCooling: (id) => (until.get(id) ?? 0) > clock(),
    block: (id, ms, kind = "minute") => {
      const end = clock() + ms;
      const current = until.get(id) ?? 0;
      // A daily limit is not turned into a minute one by a later short block.
      kinds.set(id, kind === "daily" || (current > clock() && kinds.get(id) === "daily") ? "daily" : kind);
      until.set(id, Math.max(current, end));
    },
    limit: (id) => {
      const left = (until.get(id) ?? 0) - clock();
      return left > 0 ? { kind: kinds.get(id) ?? "minute", retryAfterMs: left } : null;
    },
  };
  // A cooldown with its own clock belongs to a test; only the server's are tracked.
  if (!now) tracked().add(cooldown);
  return cooldown;
}

/** True while any route's cooldown says provider `id` should be skipped. It reads state and calls nothing. */
export function providerIsCooling(id: string): boolean {
  for (const cooldown of tracked()) if (cooldown.isCooling(id)) return true;
  return false;
}

/** How long to leave a provider alone after it says its model doesn't exist or was decommissioned (C9). */
export const DEAD_MODEL_MS = 10 * 60_000;

/**
 * Error bodies that say the model is gone, as Groq ("model_decommissioned", "does not exist"),
 * Cloudflare ("No such model") and Ollama (`model "x" not found, try pulling it first`) word it.
 */
const MODEL_GONE = /decommission|model_not_found|does not exist|no such model|model not found|unknown model|model\s+\\?["'][^"'\\]*\\?["']\s+not found/i;

/** How long to leave the local provider alone after it timed out or refused the connection, so a hung server costs one wait, not one per request. */
export const LOCAL_DOWN_MS = 30_000;

/** True when a refused request says the model doesn't exist or was retired. Reads the error body; never logs it. */
async function modelIsGone(res: Response): Promise<boolean> {
  if (![400, 404, 410].includes(res.status)) return false;
  const text = await res.text().catch(() => "");
  return MODEL_GONE.test(text.slice(0, 4000));
}

/** How long to leave a provider alone after a 429: its Retry-After in seconds, 30 s if missing, at most 5 minutes. */
export function retryAfterMs(header: string | null): number {
  const seconds = Number(header);
  if (!header || !Number.isFinite(seconds) || seconds <= 0) return 30_000;
  return Math.min(seconds * 1000, 300_000);
}

/** A daily allowance is what Groq's 429 body names: "tokens per day (TPD)" or "requests per day (RPD)". */
const DAILY_LIMIT = /tokens per day|requests per day|\bTPD\b|\bRPD\b/i;

/** A daily limit is left alone at least this long (probes would only fail again), and at most this long before asking again. */
export const DAILY_COOLDOWN_MIN_MS = 10 * 60_000;
export const DAILY_COOLDOWN_MAX_MS = 60 * 60_000;

/**
 * What a 429 means, from its Retry-After header and body text (the body is only read here, never kept
 * or logged). A per-minute limit waits what `retryAfterMs` says (30 s if missing, at most 5 minutes);
 * a per-day one waits what the header says, but between 10 and 60 minutes.
 */
export function classifyRateLimit(retryAfter: string | null, body: string): Limit {
  if (!DAILY_LIMIT.test(body.slice(0, 4000))) return { kind: "minute", retryAfterMs: retryAfterMs(retryAfter) };
  const seconds = Number(retryAfter);
  const asked = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
  return { kind: "daily", retryAfterMs: Math.min(DAILY_COOLDOWN_MAX_MS, Math.max(DAILY_COOLDOWN_MIN_MS, asked)) };
}

export interface StreamOptions {
  order: ProviderId[];
  configs: Record<ProviderId, ProviderConfig>;
  fetchImpl?: typeof fetch;
  firstTokenTimeoutMs?: number;
  signal?: AbortSignal;
  /** Shared across requests, so a provider that said 429 is skipped until it recovers. */
  cooldown?: ProviderCooldown;
  /** Shared across requests, so a provider whose model is gone is skipped for DEAD_MODEL_MS. */
  deadModels?: ProviderCooldown;
  /** Give up on a stream that goes quiet for this long after its first token. */
  idleTimeoutMs?: number;
  /** Longest answer allowed; three replies need about 400 tokens. */
  maxTokens?: number;
  temperature?: number;
}

const PS_TIMEOUT_MS = 800;

/** "qwen2.5" and "qwen2.5:latest" are the same model to Ollama. */
function sameModel(a: unknown, b: string): boolean {
  const bare = (name: string) => name.replace(/:latest$/, "");
  return typeof a === "string" && bare(a) === bare(b);
}

/**
 * Whether the local server has the model in memory: true or false when an Ollama server says so,
 * null when it can't (another kind of server, an error, no answer in time). Never throws.
 */
export async function localModelLoaded(cfg: ProviderConfig, fetchImpl: typeof fetch): Promise<boolean | null> {
  if (!cfg.psUrl) return null;
  try {
    const res = await fetchImpl(cfg.psUrl, { signal: AbortSignal.timeout(PS_TIMEOUT_MS) });
    if (!res.ok) return null;
    const body = (await res.json()) as { models?: { name?: unknown; model?: unknown }[] } | null;
    if (!Array.isArray(body?.models)) return null;
    return body.models.some((m) => sameModel(m?.name, cfg.model) || sameModel(m?.model, cfg.model));
  } catch {
    return null;
  }
}

/** How long a "loaded" or "not loaded" answer from the local server is trusted before it is asked again. */
export const LOADED_CACHE_MS = 30_000;

const loadedCache = new Map<string, { loaded: boolean | null; at: number }>();

/** Forgets what the local server said about its model. For tests. */
export function resetLocalLoadedCache(): void {
  loadedCache.clear();
}

/**
 * `localModelLoaded`, remembered for 30 s per process so the common case (the model is warm) adds no
 * round trip to a reply. A successful local reply says the model is loaded; a failed or timed-out one
 * forgets the answer, so the next request asks again.
 */
async function localLoaded(cfg: ProviderConfig, fetchImpl: typeof fetch): Promise<boolean | null> {
  const key = `${cfg.psUrl}|${cfg.model}`;
  const hit = loadedCache.get(key);
  if (hit && Date.now() - hit.at < LOADED_CACHE_MS) return hit.loaded;
  const loaded = await localModelLoaded(cfg, fetchImpl);
  loadedCache.set(key, { loaded, at: Date.now() });
  return loaded;
}

function rememberLocal(cfg: ProviderConfig, loaded: boolean | null): void {
  const key = `${cfg.psUrl}|${cfg.model}`;
  if (loaded === null) loadedCache.delete(key);
  // A reply from a model already known to be loaded changes nothing, so the 30 s still run from the last check.
  else if (loadedCache.get(key)?.loaded !== loaded) loadedCache.set(key, { loaded, at: Date.now() });
}

async function firstContent(stream: AsyncGenerator<string>, deadline: number): Promise<string | null> {
  while (true) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return null;
    const next = stream.next();
    next.catch(() => {});
    let timer: ReturnType<typeof setTimeout> | undefined;
    const result = await Promise.race([
      next,
      new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => resolve("timeout"), remaining);
      }),
    ]);
    clearTimeout(timer);
    if (result === "timeout" || result.done) return null;
    const text = contentDelta(result.value);
    if (text) return text;
  }
}

async function* contentOnly(
  first: string,
  stream: AsyncGenerator<string>,
  idleMs: number,
  abort: () => void,
): AsyncGenerator<string> {
  yield first;
  while (true) {
    const next = stream.next();
    next.catch(() => {});
    let timer: ReturnType<typeof setTimeout> | undefined;
    const result = await Promise.race([
      next,
      new Promise<"idle">((resolve) => {
        timer = setTimeout(() => resolve("idle"), idleMs);
      }),
    ]);
    clearTimeout(timer);
    if (result === "idle") {
      // Abort first so the pending read fails; never await return() on a stalled stream.
      abort();
      stream.return(undefined).catch(() => {});
      throw new Error(`provider stalled for ${idleMs} ms`);
    }
    if (result.done) return;
    const text = contentDelta(result.value);
    if (text) yield text;
  }
}

export async function streamCompletion(
  messages: ChatMessage[],
  opts: StreamOptions,
): Promise<{ provider: ProviderId; deltas: AsyncGenerator<string> }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const failures: string[] = [];
  let limit: Limit | undefined;
  // Groq's second model (GROQ_FALLBACK_MODEL) comes right after the first, and only once the first was
  // turned away for its limits (429, too large, or cooling): each model has its own quota.
  const attempts: { id: ProviderId; key: string; cfg: ProviderConfig; fallback: boolean }[] = [];
  for (const id of opts.order) {
    const base = opts.configs[id];
    attempts.push({ id, key: id, cfg: base, fallback: false });
    if (id === "groq" && base.fallbackModel && base.fallbackModel !== base.model) {
      attempts.push({ id, key: "groq:fallback", cfg: { ...base, model: base.fallbackModel, extraBody: groqExtraBody(base.fallbackModel) }, fallback: true });
    }
  }
  let groqLimited = false;

  for (const { id, key, cfg, fallback } of attempts) {
    if (opts.signal?.aborted) throw new AllProvidersFailedError("client aborted", limit);
    if (!cfg.apiKey) {
      failures.push(`${key}: no key`);
      continue;
    }
    if (fallback && !groqLimited) continue;
    if (opts.cooldown?.isCooling(key)) {
      failures.push(`${key}: cooling down`);
      limit = worseLimit(limit, opts.cooldown.limit?.(key) ?? undefined);
      if (id === "groq" && !fallback) groqLimited = true;
      continue;
    }
    if (opts.deadModels?.isCooling(key)) {
      failures.push(`${key}: model unavailable`);
      continue;
    }
    // The local model gets at least LOCAL_FIRST_TOKEN_MS, even when the caller asks for the cloud's 1.5 s.
    const asked = opts.firstTokenTimeoutMs ?? 1500;
    let timeoutMs = cfg.firstTokenMs ?? (id === "local" ? Math.max(asked, LOCAL_FIRST_TOKEN_MS) : asked);
    // A model the server has unloaded takes much longer to answer once; waiting for it is better than
    // giving up and showing "paused". The longer of the two budgets applies while it is not loaded.
    if (id === "local" && cfg.coldFirstTokenMs && (await localLoaded(cfg, fetchImpl)) === false) {
      timeoutMs = Math.max(timeoutMs, cfg.coldFirstTokenMs);
    }
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    const deadline = Date.now() + timeoutMs;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(cfg.url, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
        body: JSON.stringify({
          model: cfg.model,
          messages,
          stream: true,
          temperature: opts.temperature ?? 0.6,
          max_tokens: opts.maxTokens ?? 400,
          ...cfg.extraBody,
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        if (res.status === 429) {
          const found = classifyRateLimit(res.headers.get("retry-after"), await res.text().catch(() => ""));
          opts.cooldown?.block(key, found.retryAfterMs, found.kind);
          limit = worseLimit(limit, found);
          if (id === "groq" && !fallback) groqLimited = true;
        } else if (res.status === 413) {
          // Too big for this model's per-minute allowance: not a reason to stop using it for smaller requests.
          if (id === "groq" && !fallback) groqLimited = true;
        } else if (await modelIsGone(res)) opts.deadModels?.block(key, DEAD_MODEL_MS);
        opts.signal?.removeEventListener("abort", onAbort);
        if (id === "local") rememberLocal(cfg, null);
        failures.push(`${key}: HTTP ${res.status}`);
        controller.abort();
        continue;
      }
      const stream = readSSEData(res.body);
      const first = await firstContent(stream, deadline);
      if (first === null) {
        opts.signal?.removeEventListener("abort", onAbort);
        failures.push(`${id}: no first token in ${timeoutMs} ms`);
        if (id === "local") {
          opts.cooldown?.block(id, LOCAL_DOWN_MS);
          rememberLocal(cfg, null);
        }
        // Abort first so the pending read fails; never await return() on a stalled stream.
        controller.abort();
        stream.return(undefined).catch(() => {});
        continue;
      }
      clearTimeout(timer);
      // It answered, so it is in memory now.
      if (id === "local") rememberLocal(cfg, true);
      return { provider: id, deltas: contentOnly(first, stream, opts.idleTimeoutMs ?? 4000, () => controller.abort()) };
    } catch (err) {
      opts.signal?.removeEventListener("abort", onAbort);
      controller.abort();
      // A client disconnect aborts the in-flight provider request too, which surfaces here
      // as an AbortError. Stop instead of moving on to the next provider for a client that
      // has already left.
      if (opts.signal?.aborted) throw new AllProvidersFailedError("client aborted", limit);
      failures.push(`${id}: ${err instanceof Error ? err.message : String(err)}`);
      // The local server timed out or refused the connection: leave it alone for a while.
      if (id === "local") {
        opts.cooldown?.block(id, LOCAL_DOWN_MS);
        rememberLocal(cfg, null);
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw new AllProvidersFailedError(failures.join("; "), limit);
}

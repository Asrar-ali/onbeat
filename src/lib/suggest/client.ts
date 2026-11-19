import { trace } from "@/lib/perf/trace";
import { pauseOf, type PauseInfo } from "@/lib/limit-wording";
import { contextLine } from "@/lib/context";
import type { LanguagePack, Reaction } from "@/lib/language-packs/types";
import type { MemoryStore } from "@/lib/memory/store";
import { normalize } from "@/lib/text";
import type { Reply } from "@/lib/types";
import { RequestBudget, type RequestPriority } from "./budget";
import { createObjectSplitter, parseObject, type ParsedLine } from "./parse";
import type { SuggestRequestBody } from "./protocol";
import { buildSuggestRequest, clampHistory, clampInput, type RequestInput } from "./request";
import { fetchWithSession } from "@/lib/session-client";
import { guardReactions, guardReplies, HOLD_ON_REPLY, isSensitiveQuestion } from "./guard";
import { notSureReplies } from "./local-answers";
import { routeFor } from "@/harness/packs/packs";
import { shapeReplies } from "./shape";
import { isNearDuplicate, knownNoteIds, validateReply, type ValidationSources } from "./validate";

export interface SuggestInput extends RequestInput {
  /** How much the request matters when the budget is low. Defaults to "final". */
  priority?: RequestPriority;
}

export interface SuggestUpdate {
  replies: Reply[];
  reactions: Reaction[];
  done: boolean;
  provider?: string;
}

export class SuggestUnavailableError extends Error {
  /** `status`: the HTTP status the server answered with; undefined when no answer came. */
  constructor(
    detail: string,
    readonly status?: number,
    /** Why the server had no answer (a rate limit, the day's allowance, or just busy), when it said. */
    readonly pause?: PauseInfo,
  ) {
    super(`Suggestions unavailable: ${detail}`);
    this.name = "SuggestUnavailableError";
  }
}

/** The request was not sent, to stay under the rate limit. Nothing was cancelled. */
export class SuggestSkippedError extends Error {
  constructor(readonly retryInMs: number) {
    super(`Suggestion request skipped to stay under the rate limit; retry in ${retryInMs} ms`);
    this.name = "SuggestSkippedError";
  }
}

interface Deps {
  memory: MemoryStore;
  pack: LanguagePack;
  fetchImpl?: typeof fetch;
  endpoint?: string;
  /** The longest reply allowed right now, read at each request (see the capacity mode). */
  maxWords?: () => number | undefined;
  budget?: RequestBudget;
}

interface StreamOutcome {
  replies: Reply[];
  reactions: Reaction[];
  invalid: number;
  provider?: string;
  /** True when the stream ended normally (not cut off by a mid-stream failure). */
  complete: boolean;
}

const CACHE_SIZE = 20;

export class SuggestClient {
  private controller: AbortController | null = null;
  private generation = 0;
  private cache = new Map<string, SuggestUpdate>();
  private readonly budget: RequestBudget;

  constructor(private readonly deps: Deps) {
    this.budget = deps.budget ?? new RequestBudget();
  }

  cancel(): void {
    this.generation++;
    this.controller?.abort();
    this.controller = null;
  }

  /** Call when notes or phrases change, so stale suggestions aren't served from cache. */
  clearCache(): void {
    this.cache.clear();
  }

  async request(input: SuggestInput, onUpdate: (u: SuggestUpdate) => void): Promise<SuggestUpdate | null> {
    const clamped = clampInput(input);
    const { memory, pack } = this.deps;
    const maxWords = this.deps.maxWords?.();
    const line = contextLine(clamped.context, (id) => memory.getNote(id));
    const key = JSON.stringify([
      clamped.mode,
      normalize(clamped.typed.trim()),
      normalize(clamped.partnerSaid.trim()),
      clamped.context.placeId ?? "",
      clamped.context.partnerId ?? "",
      maxWords ?? null,
      input.situation ?? null,
      line,
      clampHistory(input.history).map((t) => [t.speaker, normalize(t.text.trim())]),
    ]);

    const priority = input.priority ?? "final";
    const cached = this.cache.get(key);
    if (cached) {
      this.cancel();
      onUpdate(cached);
      return cached;
    }
    // Checked before cancelling, so a skipped request never stops the one in flight.
    const wait = this.budget.take(priority);
    if (wait > 0) throw new SuggestSkippedError(wait);
    this.cancel();

    const controller = new AbortController();
    this.controller = controller;
    const generation = this.generation;
    const isCurrent = () => generation === this.generation && !controller.signal.aborted;

    trace("suggest.build");
    const { body, sources } = await buildSuggestRequest({ memory, pack, input: clamped, simple: false, maxWords });
    trace("suggest.built");
    if (!isCurrent()) return null;

    let outcome = await this.stream(body, sources, controller, isCurrent, onUpdate);
    if (outcome && outcome.replies.length === 0 && outcome.invalid > 0 && isCurrent() && this.budget.take(priority) === 0) {
      const other = outcome.provider === "cloudflare" ? "groq" : "cloudflare";
      outcome = await this.stream({ ...body, preferProvider: other }, sources, controller, isCurrent, onUpdate);
    }
    if (!outcome || !isCurrent()) return null;

    const final: SuggestUpdate = { replies: outcome.replies, reactions: outcome.reactions, done: true, provider: outcome.provider };
    onUpdate(final);
    if (outcome.complete && outcome.replies.length > 0) {
      this.cache.set(key, final);
      if (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value as string);
    }
    if (this.controller === controller) this.controller = null;
    return final;
  }

  private async stream(
    body: SuggestRequestBody,
    sources: ValidationSources,
    controller: AbortController,
    isCurrent: () => boolean,
    onUpdate: (u: SuggestUpdate) => void,
  ): Promise<StreamOutcome | null> {
    let res: Response;
    try {
      res = await fetchWithSession(
        this.deps.endpoint ?? "/api/suggest",
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: controller.signal },
        this.deps.fetchImpl,
      );
    } catch (err) {
      if (!isCurrent()) return null;
      throw new SuggestUnavailableError(err instanceof Error ? err.message : "network error");
    }
    if (!isCurrent()) return null;
    trace("suggest.headers", { status: res.status });
    if (!res.ok || !res.body) {
      const pause = await pauseOf(res);
      await res.body?.cancel().catch(() => {});
      if (res.status === 429) this.budget.drain();
      throw new SuggestUnavailableError(`HTTP ${res.status}`, res.status, pause ?? undefined);
    }

    const reactionsById = new Map(this.deps.pack.reactions.map((r) => [r.id, r]));
    // Health, identity and consent questions (C7): a reply naming something no source backs
    // still leaves the "One moment, let me type that." option rather than nothing.
    const sensitive = isSensitiveQuestion(sources.partnerSaid);
    const accepted: Reply[] = [];
    let replies: Reply[] = [];
    let reactions: Reaction[] = [];
    let invalid = 0;
    let dropped = 0;

    const handle = (parsed: ParsedLine) => {
      if (parsed.kind === "invalid") {
        invalid++;
        return;
      }
      if (parsed.kind === "reactions") {
        // On a health, identity or consent question, no chip answers yes, no or agree.
        reactions = guardReactions(parsed.ids.map((id) => reactionsById.get(id)).filter((r): r is Reaction => !!r), sources.partnerSaid, this.deps.pack).slice(0, 2);
      } else {
        if (accepted.length >= 3) return;
        const valid = validateReply({ text: parsed.text, noteIds: parsed.noteIds }, sources).ok;
        if (!valid && !sensitive) {
          dropped++;
          return;
        }
        // Ids the model made up are dropped from what the reply cites.
        const noteIds = valid ? knownNoteIds(parsed.noteIds, sources) : [];
        const noteTexts = Object.fromEntries(noteIds.map((id) => [id, sources.notes.get(id) ?? ""]));
        const reply: Reply = valid ? { text: parsed.text, noteIds, ...(noteIds.length ? { noteTexts } : {}), source: "model" } : { text: HOLD_ON_REPLY, noteIds: [], source: "model" };
        if (accepted.some((r) => isNearDuplicate(r.text, reply.text))) return;
        accepted.push(reply);
        // Unbacked answers to such a question become "One moment, let me type that.", shown once.
        replies = shapeReplies(guardReplies(accepted, sources).slice(0, 3), sources.partnerSaid, sources.typed, routeFor(body.pack).health);
      }
      if (isCurrent()) {
        trace("suggest.update", { replies: replies.length });
        onUpdate({ replies: [...replies], reactions, done: false });
      }
    };
    const splitter = createObjectSplitter(
      (obj) => {
        for (const parsed of parseObject(obj)) handle(parsed);
      },
      // Prose instead of JSON counts as invalid output, so an all-junk answer is retried.
      () => {
        invalid++;
      },
    );

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let complete = false;
    while (true) {
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await reader.read();
      } catch {
        if (!isCurrent()) return null;
        // Mid-stream failure (Task 8 R12: the reader rejects). Keep what already arrived.
        break;
      }
      if (result.done) {
        complete = true;
        break;
      }
      if (!isCurrent()) {
        await reader.cancel().catch(() => {});
        return null;
      }
      try {
        splitter.push(decoder.decode(result.value, { stream: true }));
      } catch (err) {
        await reader.cancel().catch(() => {});
        throw err;
      }
    }
    if (complete) splitter.flush();
    // Everything the model offered was dropped (an unbacked detail, or only stall lines): say so, don't show nothing.
    if (complete && replies.length === 0 && sources.partnerSaid.trim() && (dropped > 0 || accepted.length > 0)) {
      replies = notSureReplies();
      if (isCurrent()) onUpdate({ replies: [...replies], reactions, done: false });
    }
    return { replies, reactions, invalid, provider: res.headers.get("x-onbeat-provider") ?? undefined, complete };
  }
}

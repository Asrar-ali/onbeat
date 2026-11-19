import { APICallError } from "ai";
import { adaptation } from "@/harness/ability/capacity";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { checkHealthFacts, HEALTH_PACKS } from "@/harness/policy/hooks";
import { usedTokens } from "@/harness/policy/used-tokens";
import { logRoute } from "@/harness/router";
import { registerAppointmentTools } from "@/harness/tools/appointments";
import { registerCoreTools } from "@/harness/tools/core";
import { registerDocumentTools } from "@/harness/tools/documents";
import { toolForModelName } from "@/harness/tools/registry";
import { askPausedMessage, ASK_TOO_LONG } from "@/lib/limit-wording";
import { classifyRateLimit, worseLimit, type Limit } from "@/lib/server/providers";
import { sessionSecret } from "@/lib/server/session";
import { handleCall, resolvePending, type TurnState } from "./calls";
import { appendStep, formFieldsIn, readHistory, toModelMessages, type PastCall } from "./history";
import { agentBackends, agentCooldown } from "./models";
import { buildInstructions } from "./prompt";
import { capFacts, capMessages } from "./prompt-cap";
import { modelTools, runStep, StepAborted, type StepOutcome } from "./step";
import { AGENT_LIMITS, FAILED_MESSAGE, type AgentEvent, type AgentTurnRequest, type StopReason, type ToolContext } from "./types";

export interface TurnOptions {
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  maxSteps?: number;
  maxOutputTokens?: number;
  /**
   * Charges one more model step to the person's day. Called before every step after the first one of a
   * request (the request paid for its first). False means the day is used up, or the count is unavailable.
   */
  chargeStep?: () => Promise<boolean>;
}

/** Most health checks (a model call each) one turn may ask for. The lines after them are left unticked. */
export const MAX_HEALTH_CHECKS = 8;

type Waiting = "needs_approval" | "client_tool";

const TOO_MANY = "Too many things at once, so this wasn't done. Ask again after reading the other results.";

/** Approval outranks a browser tool: the person has to look either way. */
const merge = (a: Waiting | null, b: Waiting): Waiting => (a === "needs_approval" || b === "needs_approval" ? "needs_approval" : "client_tool");

const stop = (reason: StopReason, message?: string): AgentEvent => (message ? { t: "stop", reason, message } : { t: "stop", reason });
/** A stop the browser continues from carries the steps used so far, which it sends back. */
const pause = (reason: Waiting, steps: number): AgentEvent => ({ t: "stop", reason, steps });

/**
 * One stateless turn. First the calls left waiting by the last turn are settled (the browser's
 * results, the person's approvals, or neither); then the model runs step by step, every tool call
 * going through the gate, until it answers (done), needs the person or the browser, or runs out of
 * steps, tokens or time. The last event is always a stop. Nothing is logged but the route taken.
 */
export async function* runAgentTurn(req: AgentTurnRequest, opts: TurnOptions = {}): AsyncGenerator<AgentEvent> {
  const env = opts.env ?? process.env;
  const signal = opts.signal;
  const maxSteps = opts.maxSteps ?? AGENT_LIMITS.maxSteps;
  const maxOutputTokens = opts.maxOutputTokens ?? AGENT_LIMITS.maxOutputTokens;
  registerCoreTools();
  registerAppointmentTools();
  registerDocumentTools();
  // Steps count across the turns of one request (browser tools, approvals), from what the browser says.
  let steps = Math.min(maxSteps, Math.max(0, Math.floor(req.continuation?.steps ?? 0)));

  try {
    const history = readHistory(req.messages);
    const health = !!req.pack && HEALTH_PACKS.has(req.pack);
    const backends = await agentBackends(env, { lowEnergy: req.ability.lowEnergy, privateMode: req.privateMode, health });
    let checks = 0;
    const sources = { notes: req.notes, userTexts: history.userTexts, partnerSaid: history.partnerSaid };
    const ctx: ToolContext = {
      sessionId: req.sessionId,
      notes: req.notes,
      userTexts: history.userTexts,
      untrustedTexts: history.untrustedTexts,
      partnerSaid: history.partnerSaid,
      pack: req.pack,
      localNow: req.localNow,
      ownWords: req.ownWords ?? [],
      maxReplyWords: adaptation(req.ability.mode, DEFAULT_ABILITY).maxReplyWords,
      signal,
      get formFields() {
        return formFieldsIn(history);
      },
      checkHealth: async (draft) => {
        // Each check is a model call: at most 8 a turn, each paid from the day. A line not checked is "invented": unticked, Added by OnBeat.
        if (checks >= MAX_HEALTH_CHECKS) return "invented";
        checks++;
        if (opts.chargeStep && !(await opts.chargeStep())) return "invented";
        return checkHealthFacts(draft, capFacts(sources), (messages) => backends.ask(messages, signal));
      },
    };
    const state: TurnState = {
      req,
      ctx,
      trust: { user: history.userTexts, untrusted: history.untrustedTexts, known: req.notes.map((n) => n.text) },
      secret: sessionSecret(env),
      store: usedTokens(env),
      now: Date.now,
    };

    let waiting: Waiting | null = null;
    for (const p of history.pending) {
      const r = yield* resolvePending(p, state);
      if (r.kind === "waiting") waiting = merge(waiting, r.reason);
      else p.outcome = r.outcome;
    }
    if (waiting) return yield pause(waiting, steps);
    if (signal?.aborted) return yield stop("aborted");
    if (!backends.models.length) return yield stop("error", FAILED_MESSAGE);
    // Every model is waiting out a limit: say so now instead of asking each one to say no again.
    const waits = backends.models.map((m) => agentCooldown.limit?.(m.entry.provider) ?? null);
    if (waits.every((w) => w !== null)) {
      const l = waits.reduce<Limit | undefined>((a, w) => worseLimit(a, w ?? undefined), undefined);
      if (l) return yield stop("error", askPausedMessage(l.kind, l.retryAfterMs));
    }

    const tools = modelTools();
    const instructions = buildInstructions(req, ctx.maxReplyWords);
    let model = 0;
    let fellBack = false;
    let used = 0;
    let ran = 0;
    let limit: Limit | undefined;
    let sawTooBig = false;

    for (;;) {
      if (signal?.aborted) return yield stop("aborted");
      if (steps >= maxSteps) return yield stop("max_steps");
      if (used >= maxOutputTokens) return yield stop("budget");
      // The day is counted per model step: the first step of a request is paid for already.
      if (ran > 0 && opts.chargeStep && !(await opts.chargeStep())) return yield stop("budget");
      ran++;

      const { entry, model: lm } = backends.models[model];
      const started = Date.now();
      let outcome: StepOutcome;
      try {
        outcome = yield* runStep(lm, { instructions, messages: capMessages(toModelMessages(history), instructions.length), tools, maxOutputTokens: maxOutputTokens - used, signal });
      } catch (err) {
        if (err instanceof StepAborted || signal?.aborted) return yield stop("aborted");
        let found: Limit | undefined;
        let tooBig = false;
        if (APICallError.isInstance(err) && err.statusCode === 429) {
          found = classifyRateLimit(err.responseHeaders?.["retry-after"] ?? null, err.responseBody ?? err.message);
          agentCooldown.block(entry.provider, found.retryAfterMs, found.kind);
        } else if (APICallError.isInstance(err) && err.statusCode === 413) tooBig = true;
        limit = worseLimit(limit, found);
        sawTooBig = sawTooBig || tooBig;
        logRoute("agent.plan", entry, Date.now() - started, "fail");
        // One more model, once per turn; then the person is told.
        if (!fellBack && model + 1 < backends.models.length) {
          fellBack = true;
          model++;
          continue;
        }
        return yield stop("error", limit ? askPausedMessage(limit.kind, limit.retryAfterMs) : sawTooBig ? ASK_TOO_LONG : FAILED_MESSAGE);
      }
      logRoute("agent.plan", entry, Date.now() - started, fellBack ? "fallback" : "ok");
      steps++;
      used += outcome.outputTokens;

      if (!outcome.calls.length) return yield stop(outcome.finishReason === "length" ? "budget" : "done");

      // A tool that doesn't exist, or arguments that don't fit: nothing from this step runs.
      const bad = outcome.calls.find((c) => c.invalid || !toolForModelName(c.modelName));
      if (bad) {
        yield { t: "tool_result", id: bad.id, ok: false, error: "OnBeat can't do that." };
        return yield stop("error", FAILED_MESSAGE);
      }

      const calls: PastCall[] = [];
      for (const [i, c] of outcome.calls.entries()) {
        const call = { id: c.id, tool: toolForModelName(c.modelName)!.name, args: c.input };
        if (i >= AGENT_LIMITS.callsPerStep) {
          // Too many at once: the model is told, and can ask again after it reads the others' results.
          const skipped = { ok: false, error: TOO_MANY };
          yield { t: "tool_call", ...call };
          yield { t: "tool_result", id: call.id, ...skipped };
          calls.push({ ...call, outcome: skipped });
          continue;
        }
        const r = yield* handleCall(call, state, { fresh: true });
        calls.push({ ...call, outcome: r.kind === "done" ? r.outcome : undefined });
        if (r.kind === "waiting") waiting = merge(waiting, r.reason);
      }
      if (waiting) return yield pause(waiting, steps);
      appendStep(history, outcome.text, calls);
    }
  } catch {
    // Nothing about the failure is kept: a provider's error can echo the request.
    yield signal?.aborted ? stop("aborted") : stop("error", FAILED_MESSAGE);
  }
}

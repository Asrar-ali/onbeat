import { gate } from "@/harness/policy/gate";
import { tickedByDefault, type ReviewLine } from "@/harness/policy/lines";
import type { Trust } from "@/harness/policy/hooks";
import type { UsedTokens } from "@/harness/policy/used-tokens";
import { groundLine } from "@/harness/policy/grounding";
import { groundSources, reviewLines, ToolError } from "@/harness/tools/core";
import { getTool } from "@/harness/tools/registry";
import type { PastCall } from "./history";
import type { KeptLine } from "@/harness/policy/types";
import type { AgentEvent, AgentTurnRequest, ApprovalGrant, Handoff, ToolContext, ToolDef } from "./types";

/** What a turn knows while it handles calls. */
export interface TurnState {
  req: AgentTurnRequest;
  ctx: ToolContext;
  trust: Trust;
  secret: string | null;
  store: UsedTokens;
  now: () => number;
}

export type Outcome = { ok: boolean; result?: unknown; error?: string };
export type CallResult = { kind: "done"; outcome: Outcome } | { kind: "waiting"; reason: "needs_approval" | "client_tool" };

const BAD_ARGS = "Those details didn't fit, so nothing was done.";
const FAILED = "That didn't work, so nothing was done.";
const NOT_RUN = "This wasn't done.";
export const NOT_APPROVED = "The person didn't approve this, so nothing was done.";
export const NOTHING_KEPT = "The person kept none of these lines, so nothing was saved.";
const KEPT_MISMATCH = "Those lines don't match what was proposed, so nothing was done.";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTool = ToolDef<any, any>;

const summaryOf = (def: AnyTool, args: unknown) => def.summary?.(args) ?? `Use ${def.name}.`;
const previewOf = (def: AnyTool, args: unknown) => def.preview?.(args) ?? JSON.stringify(args, null, 2);

/**
 * The words of the lines the person kept. Each names one of the proposed lines, once; its words are
 * the proposed ones unless the person changed them on the card. Anything else is refused.
 */
function keptText(kept: KeptLine[], proposed: string[]): string[] {
  const seen = new Set<number>();
  return kept.map((k) => {
    if (!Number.isInteger(k.i) || k.i < 0 || k.i >= proposed.length || seen.has(k.i)) throw new ToolError(KEPT_MISMATCH);
    seen.add(k.i);
    return (k.text ?? proposed[k.i]).trim();
  });
}

/** The post-hook: a receipt for anything that changed the person's data or left for their apps. */
function receipt(def: AnyTool, id: string, args: unknown, result: unknown, at: number): AgentEvent | null {
  if (def.tier !== "local" && def.tier !== "external") return null;
  const event: AgentEvent = { t: "receipt", actionId: id, tool: def.name, summary: summaryOf(def, args), at };
  return def.tier === "external" ? { ...event, handoff: result as Handoff } : event;
}

function* done(id: string, outcome: Outcome): Generator<AgentEvent, CallResult> {
  yield { t: "tool_result", id, ...outcome };
  return { kind: "done", outcome };
}

/**
 * One tool call through the gate: it runs (a server tool here, a client tool in the browser), waits
 * for the person's yes, or is refused. `fresh` is a call the model just made (it gets a tool_call
 * event); an approved one from an earlier turn was already shown to the person.
 */
export async function* handleCall(call: { id: string; tool: string; args: unknown }, state: TurnState, opts: { grant?: ApprovalGrant; fresh: boolean }): AsyncGenerator<AgentEvent, CallResult> {
  const def = getTool(call.tool);
  const parsed = def?.args.safeParse(call.args);
  if (!def || !parsed?.success) return yield* done(call.id, { ok: false, error: BAD_ARGS });
  let args = parsed.data;
  // Judged on what the model wrote, before normalize drops lines the person didn't give.
  const note = def.notice?.(args, state.ctx);
  // A title the person didn't give, and the like, is replaced before anything else sees the call.
  if (def.normalize) {
    const normal = def.args.safeParse(def.normalize(args, state.ctx));
    if (!normal.success) return yield* done(call.id, { ok: false, error: BAD_ARGS });
    args = normal.data;
  }

  // Pre-hooks (the reply guard, the health check): what fails them is never put to the person.
  if (def.precheck) {
    try {
      await def.precheck(args, state.ctx, "propose");
    } catch (err) {
      return yield* done(call.id, { ok: false, error: err instanceof ToolError ? err.message : FAILED });
    }
  }

  // The no-invention gate: every line is tagged by where it came from. Needed to ask, and for a yes
  // that doesn't say which lines the person kept (then only their own lines are used).
  const kept = opts.grant?.kept;
  const proposed = def.lines?.(args, state.ctx) ?? [];
  let items: ReviewLine[] | undefined;
  if (proposed.length && !kept) {
    try {
      items = await reviewLines(proposed, state.ctx, def.name === "script.prepare" ? { maxWords: state.ctx.maxReplyWords } : undefined);
    } catch (err) {
      return yield* done(call.id, { ok: false, error: err instanceof ToolError ? err.message : FAILED });
    }
  }
  // A line the person didn't give is never saved without their tick, whatever the standing policy says.
  const added = !!items?.some((i) => !tickedByDefault(i)) || !!note;
  const policy = added && def.tier !== "external" ? { ...state.req.policy, [def.tier]: "ask" as const } : state.req.policy;

  const decision = await gate(
    { call: { id: call.id, tool: def.name, args }, tier: def.tier, summary: summaryOf(def, args), preview: previewOf(def, args), policy, sessionId: state.req.sessionId, grant: opts.grant, trust: state.trust },
    { secret: state.secret, store: state.store, now: state.now },
  );
  if (decision.kind === "refuse") return yield* done(call.id, { ok: false, error: decision.reason });
  if (decision.kind === "ask") {
    yield { t: "needs_approval", action: items ? { ...decision.action, items, ...(note ? { note } : {}) } : decision.action, token: decision.token };
    return { kind: "waiting", reason: "needs_approval" };
  }

  let chosen = args;
  if (def.withLines && proposed.length && (kept || items)) {
    try {
      const lines = kept ? keptText(kept, proposed) : items!.filter(tickedByDefault).map((i) => i.text);
      const parsed = def.args.safeParse(def.withLines(args, lines));
      if (!parsed.success) throw new ToolError(NOTHING_KEPT);
      chosen = parsed.data;
      // What the person kept, edits included, gets the same checks as the proposal (a line too long to say).
      await def.precheck?.(chosen, state.ctx, "chosen");
    } catch (err) {
      return yield* done(call.id, { ok: false, error: err instanceof ToolError ? err.message : NOTHING_KEPT });
    }
  }

  if (def.where === "client") {
    yield { t: "client_tool", id: call.id, tool: def.name, args: chosen };
    return { kind: "waiting", reason: "client_tool" };
  }

  if (opts.fresh) yield { t: "tool_call", id: call.id, tool: def.name, args: chosen };
  let result: unknown;
  try {
    result = await def.run(chosen, state.ctx);
  } catch (err) {
    return yield* done(call.id, { ok: false, error: err instanceof ToolError ? err.message : FAILED });
  }
  const out = yield* done(call.id, { ok: true, result });
  const r = receipt(def, call.id, chosen, result, state.now());
  if (r) yield r;
  return out;
}

/**
 * A call from an earlier turn that had no result: the browser's result for a client tool, the
 * person's yes for an action (run through the gate again), or neither, which the model is told.
 */
export async function* resolvePending(p: PastCall, state: TurnState): AsyncGenerator<AgentEvent, CallResult> {
  const def = getTool(p.tool);
  if (!def) return yield* done(p.id, { ok: false, error: BAD_ARGS });

  const fromClient = state.req.clientResults.find((r) => r.id === p.id);
  if (def.where === "client" && fromClient) {
    const outcome: Outcome = fromClient.ok
      ? { ok: true, result: fromClient.result }
      : { ok: false, error: typeof fromClient.result === "string" ? fromClient.result.slice(0, 300) : FAILED };
    const out = yield* done(p.id, outcome);
    const parsed = def.args.safeParse(p.args);
    const r = fromClient.ok && parsed.success ? receipt(def, p.id, parsed.data, fromClient.result, state.now()) : null;
    if (r) yield r;
    return out;
  }

  const grant = state.req.approvals.find((a) => a.actionId === p.id);
  if (grant) return yield* handleCall(p, state, { grant, fresh: false });

  // The policy that was in force: a line that wasn't the person's own forced a card even under "auto".
  const parsed = def.args.safeParse(p.args);
  const forced = parsed.success && (def.lines?.(parsed.data, state.ctx) ?? []).some((l) => groundLine(l, groundSources(state.ctx)).source !== "you");
  const neededYes = def.tier === "external" || state.req.policy[def.tier] === "ask" || forced;
  return yield* done(p.id, { ok: false, error: neededYes ? NOT_APPROVED : NOT_RUN });
}

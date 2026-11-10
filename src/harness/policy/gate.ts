import { consumeApproval, signApproval, verifyApproval } from "./approval";
import { untrustedOrigin, UNTRUSTED_WARNING, type Trust } from "./hooks";
import type { ApprovalGrant, ProposedAction, RiskTier, StandingPolicy } from "./types";
import type { UsedTokens } from "./used-tokens";

export interface GateInput {
  call: { id: string; tool: string; args: unknown };
  tier: RiskTier;
  /** Plain words for the approval card. */
  summary: string;
  /** The full outbound body, for the approval card. */
  preview: string;
  policy: StandingPolicy;
  /** The cookie session joined with the client's conversation id. */
  sessionId: string;
  /** The person's yes for this call, when they gave one. */
  grant?: ApprovalGrant;
  trust: Trust;
}

export type GateDecision =
  | { kind: "run" }
  | { kind: "ask"; action: ProposedAction; token: string; warning: boolean }
  | { kind: "refuse"; reason: string };

export interface GateOptions {
  /** SESSION_SECRET; null when it is not set, and then nothing that needs a yes can run. */
  secret: string | null;
  /** Remembers used tokens. */
  store: UsedTokens;
  now?: () => number;
}

const REFUSED = "That approval doesn't match this action, or was already used. Nothing was done.";
const UNCHECKABLE = "Approvals can't be checked right now, so nothing was done. Try again in a moment.";

/**
 * Decides whether a tool call runs now, waits for the person's yes, or is refused. `read`, `draft`
 * and `local` follow the standing policy; `external` always waits. A yes is an HMAC token over the
 * exact action (see approval.ts) that works once. An external action whose words came from
 * untrusted text is shown with a warning, and only a yes given to the warned card runs it.
 */
export async function gate(input: GateInput, opts: GateOptions): Promise<GateDecision> {
  const { call, tier, policy } = input;
  if (tier !== "external" && policy[tier] === "auto") {
    // A yes that comes with a call the policy lets through is spent all the same, so it cannot be replayed later under "ask".
    if (input.grant && opts.secret) {
      const signed = { sessionId: input.sessionId, actionId: call.id, tool: call.tool, args: call.args };
      const verified = verifyApproval(input.grant.token, signed, opts.secret, opts.now?.() ?? Date.now());
      if (verified.ok) await consumeApproval(input.grant.token, verified.expires, opts.store, opts.now?.() ?? Date.now()).catch(() => false);
    }
    return { kind: "run" };
  }
  if (!opts.secret) return { kind: "refuse", reason: "Approvals can't be checked on this server, so nothing was done." };

  const now = opts.now?.() ?? Date.now();
  const signed = { sessionId: input.sessionId, actionId: call.id, tool: call.tool, args: call.args };
  const warning = tier === "external" && untrustedOrigin(call.args, input.trust);
  const ask = (): GateDecision => ({
    kind: "ask",
    action: { id: call.id, tool: call.tool, args: call.args, tier, summary: warning ? `${UNTRUSTED_WARNING} ${input.summary}` : input.summary, preview: input.preview, ...(warning ? { warned: true } : {}) },
    token: signApproval({ ...signed, warned: warning }, opts.secret!, now),
    warning,
  });

  if (!input.grant) return ask();
  if (input.grant.actionId !== call.id) return { kind: "refuse", reason: REFUSED };
  const verified = verifyApproval(input.grant.token, signed, opts.secret, now);
  if (!verified.ok) return { kind: "refuse", reason: REFUSED };
  // The person said yes to a card that didn't warn them: show them the warning first.
  if (warning && !verified.warned) return ask();
  let first: boolean;
  try {
    first = await consumeApproval(input.grant.token, verified.expires, opts.store, now);
  } catch {
    // Fail closed: if the store can't say the yes is unused, it isn't used.
    return { kind: "refuse", reason: UNCHECKABLE };
  }
  if (!first) return { kind: "refuse", reason: REFUSED };
  return { kind: "run" };
}

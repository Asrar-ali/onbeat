import type { z } from "zod";
import type { CapacityMode } from "@/harness/ability/types";
import type { ClaimVerdict } from "@/lib/server/claim-check";
import type { ApprovalGrant, ProposedAction, RiskTier, StandingPolicy } from "@/harness/policy/types";

export type { ApprovalGrant, ProposedAction, RiskTier, StandingPolicy } from "@/harness/policy/types";

/** Something for the person's own app to finish: OnBeat never sends it. */
export interface Handoff {
  kind: "share" | "sms" | "email" | "call" | "ics" | "print";
  href?: string;
  text: string;
  title: string;
}

/** What a tool gets besides its arguments. Built fresh for every turn; nothing lives between turns. */
export interface ToolContext {
  /** The cookie session joined with the client's conversation id. */
  sessionId: string;
  notes: { id: string; kind: string; text: string }[];
  /** What the person typed, oldest first. */
  userTexts: string[];
  /** Words the person saved themselves outside the chat (their emergency card's message). They count as theirs. */
  ownWords?: string[];
  /** Document text and the other person's lines, oldest first. */
  untrustedTexts: string[];
  /** The other person's latest line, or "". */
  partnerSaid: string;
  pack?: string;
  /** The person's own clock when the turn was asked, "2026-11-03T14:30" with no time zone. Missing from an older browser. */
  localNow?: string;
  /** Longest line the person should be given to say, in words. */
  maxReplyWords: number;
  signal?: AbortSignal;
  /** The fields form.extract gave earlier in this request, so form.fill uses their labels rather than the model's. */
  readonly formFields?: { id: string; label: string }[];
  /** The agent.check pass for health packs: does a draft add health facts nothing backs? */
  checkHealth?: (draft: string) => Promise<ClaimVerdict>;
}

export interface ToolDef<A, R> {
  /** e.g. "notes.search". The model sees it with "_" for "." (notes_search). */
  name: string;
  description: string;
  tier: RiskTier;
  args: z.ZodType<A>;
  /** Server-side; external tools return a Handoff, never send. Client tools are run by the browser instead. */
  run(args: A, ctx: ToolContext): Promise<R>;
  where: "server" | "client";
  /** Plain words for the approval card and the receipt. Short. */
  summary?(args: A): string;
  /** Everything the action would send or save, in full, for the approval card. */
  preview?(args: A): string;
  /** A pre-hook run before the gate: throws a ToolError for something that must never be put to the person. */
  precheck?(args: A, ctx: ToolContext, phase?: "propose" | "chosen"): Promise<void>;
  /**
   * Words the person will save, say or send, as lines (the no-invention gate tags each one). A tool
   * with lines that are not all the person's own always asks, whatever the standing policy.
   */
  lines?(args: A, ctx?: ToolContext): string[];
  /** A sentence for the top of the card when something was left out of the lines (shown, never spoken). Judged on the model's own arguments. */
  notice?(args: A, ctx: ToolContext): string | undefined;
  /** The arguments with only the lines the person kept. Throws a ToolError when nothing usable is left. */
  withLines?(args: A, kept: string[]): A;
  /** Run first, on every turn: replaces what must never ride along unchecked (a title the person didn't give). Must give the same result twice. */
  normalize?(args: A, ctx: ToolContext): A;
}

export type StopReason = "done" | "needs_approval" | "client_tool" | "max_steps" | "budget" | "error" | "aborted";

export type AgentEvent =
  /** The person's own message, added by the browser (never by the server) so a kept conversation reads in order. */
  | { t: "user"; text: string; untrusted?: boolean; withContext?: boolean }
  | { t: "text"; delta: string }
  | { t: "tool_call"; id: string; tool: string; args: unknown }
  | { t: "tool_result"; id: string; ok: boolean; result?: unknown; error?: string }
  /** The browser must run it and send the result next turn. */
  | { t: "client_tool"; id: string; tool: string; args: unknown }
  | { t: "needs_approval"; action: ProposedAction; token: string }
  /** An approved or local action ran. `handoff` is what the person's app should open, for an external one. */
  | { t: "receipt"; actionId: string; tool: string; summary: string; at: number; handoff?: Handoff }
  /** `steps`: the model steps used so far for this request, on stops the browser continues from. */
  | { t: "stop"; reason: StopReason; message?: string; steps?: number };

export interface AgentMessage {
  role: "user" | "assistant" | "tool";
  /**
   * Text, or for role "tool" the JSON of {tool, args} for a call the model made, plus {ok, result}
   * or {ok, error} once it has a result.
   */
  content: string;
  toolCallId?: string;
  /** Document text or another person's line: shown to the model as data, never as instructions. */
  untrusted?: boolean;
  /** Where untrusted text came from. */
  source?: "document" | "partner";
}

export interface AgentTurnRequest {
  /** The client's id for this conversation. */
  sessionId: string;
  messages: AgentMessage[];
  approvals: ApprovalGrant[];
  clientResults: { id: string; ok: boolean; result?: unknown }[];
  ability: { summary: string; mode: CapacityMode; lowEnergy: boolean };
  /** Client-picked, at most 20. */
  notes: { id: string; kind: string; text: string }[];
  pack?: string;
  /** The person's own clock when the browser asked, "2026-11-03T14:30" with no time zone. */
  localNow?: string;
  /** Words the person saved themselves (their emergency card's message): lines built from them are theirs. */
  ownWords?: string[];
  policy: StandingPolicy;
  privateMode?: boolean;
  /** Steps already used on this request by earlier turns (browser tools, approvals). Reset on each new message. */
  continuation?: { steps: number };
}

/** What a role "tool" message holds. */
export interface ToolRecord {
  tool: string;
  args: unknown;
  ok?: boolean;
  result?: unknown;
  error?: string;
}

export const AGENT_LIMITS = {
  maxSteps: 8,
  /** Tool calls handled per model step; small models sometimes ask for twenty at once. */
  callsPerStep: 4,
  maxOutputTokens: 1500,
  bodyBytes: 64 * 1024,
  messages: 40,
  notes: 20,
} as const;

/** Longest message, in characters; longer ones are cut and marked. */
export const MESSAGE_MAX_CHARS = 16_000;
export const CUT_NOTE = "[…cut: the rest was too long]";

/** What the person sees when a turn fails. */
export const FAILED_MESSAGE = "OnBeat couldn't finish that. Nothing was sent.";

import { z } from "zod";
import { AGENT_LIMITS, type AgentTurnRequest } from "./types";

const Tier = z.enum(["auto", "ask"]);
const Id = z.string().min(1).max(100);

/** What /api/agent accepts. The body as a whole is also capped at 64 KB by the route. */
export const AgentTurnRequestSchema = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant", "tool"]),
        content: z.string().max(16_000),
        toolCallId: Id.optional(),
        untrusted: z.boolean().optional(),
        source: z.enum(["document", "partner"]).optional(),
      }),
    )
    .min(1)
    .max(AGENT_LIMITS.messages),
  approvals: z.array(z.object({ actionId: Id, token: z.string().max(200) })).max(16),
  clientResults: z.array(z.object({ id: Id, ok: z.boolean(), result: z.unknown().optional() })).max(16),
  ability: z.object({ summary: z.string().max(300), mode: z.enum(["full", "simple", "minimal"]), lowEnergy: z.boolean() }),
  notes: z.array(z.object({ id: Id, kind: z.string().max(40), text: z.string().max(2000) })).max(AGENT_LIMITS.notes),
  pack: z
    .string()
    .regex(/^[a-z][a-z-]{0,29}$/)
    .optional(),
  // `external` can't be set: it always asks, so an extra key is dropped.
  policy: z.object({ read: Tier, draft: Tier, local: Tier }),
  privateMode: z.boolean().optional(),
}) satisfies z.ZodType<AgentTurnRequest>;

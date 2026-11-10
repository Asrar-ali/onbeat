import { z } from "zod";
import { AGENT_LIMITS, CUT_NOTE, MESSAGE_MAX_CHARS, type AgentTurnRequest } from "./types";

/**
 * A message over 16,000 characters is cut, not refused, so one long paste can't break the
 * conversation. A tool record keeps its JSON: only its result is replaced by the note.
 */
export function fitMessage(role: "user" | "assistant" | "tool", content: string): string {
  if (content.length <= MESSAGE_MAX_CHARS) return content;
  if (role === "tool") {
    try {
      const record = JSON.parse(content) as { tool?: unknown; args?: unknown; ok?: unknown };
      const cut = JSON.stringify({ tool: record.tool, args: record.args, ...(typeof record.ok === "boolean" ? { ok: record.ok, result: CUT_NOTE } : {}) });
      if (cut.length <= MESSAGE_MAX_CHARS) return cut;
    } catch {}
  }
  return `${content.slice(0, MESSAGE_MAX_CHARS)}\n${CUT_NOTE}`;
}

const Tier = z.enum(["auto", "ask"]);
const Id = z.string().min(1).max(100);

/** What /api/agent accepts. The body as a whole is also capped at 64 KB by the route. */
export const AgentTurnRequestSchema = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  messages: z
    .array(
      z
        .object({
          role: z.enum(["user", "assistant", "tool"]),
          // The 64 KB body limit bounds it; anything over 16,000 characters is cut below.
          content: z.string(),
          toolCallId: Id.optional(),
          untrusted: z.boolean().optional(),
          source: z.enum(["document", "partner"]).optional(),
        })
        .transform((m) => ({ ...m, content: fitMessage(m.role, m.content) })),
    )
    .min(1)
    .max(AGENT_LIMITS.messages),
  approvals: z
    .array(
      z.object({
        actionId: Id,
        token: z.string().max(200),
        // The lines the person kept on the card, as they left them.
        kept: z
          .array(z.object({ i: z.number().int().min(0).max(29), text: z.string().trim().min(1).max(500).optional() }))
          .max(30)
          .optional(),
      }),
    )
    .max(16),
  clientResults: z.array(z.object({ id: Id, ok: z.boolean(), result: z.unknown().optional() })).max(16),
  ability: z.object({ summary: z.string().max(300), mode: z.enum(["full", "simple", "minimal"]), lowEnergy: z.boolean() }),
  notes: z.array(z.object({ id: Id, kind: z.string().max(40), text: z.string().max(2000) })).max(AGENT_LIMITS.notes),
  pack: z
    .string()
    .regex(/^[a-z][a-z-]{0,29}$/)
    .optional(),
  localNow: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    .optional(),
  ownWords: z.array(z.string().max(300)).max(3).optional(),
  // `external` can't be set: it always asks, so an extra key is dropped.
  policy: z.object({ read: Tier, draft: Tier, local: Tier }),
  privateMode: z.boolean().optional(),
  continuation: z.object({ steps: z.number().int().min(0).max(100) }).optional(),
}) satisfies z.ZodType<AgentTurnRequest>;

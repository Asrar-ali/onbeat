import { z } from "zod";

export const SuggestRequestSchema = z.object({
  mode: z.enum(["replies", "replies+reactions"]),
  typed: z.string().max(500),
  partnerSaid: z.string().max(1000),
  contextLine: z.string().max(300),
  notes: z.array(z.object({ id: z.string().max(64), text: z.string().max(300) })).max(12),
  examples: z.array(z.string().max(200)).max(5),
  reactions: z.array(z.object({ id: z.string().max(32), text: z.string().max(60) })).max(30),
  maxWords: z.number().int().min(5).max(25),
  /** The conversation apart from the line being answered (your lines since included), oldest first (C3). */
  history: z.array(z.object({ speaker: z.enum(["partner", "user"]), text: z.string().max(300) })).max(4).optional(),
  preferProvider: z.enum(["groq", "cloudflare"]).optional(),
  /** The situation pack the person picked (see src/harness/packs). An id this server does not know is treated as none. */
  pack: z
    .string()
    .regex(/^[a-z][a-z-]{0,29}$/)
    .optional(),
});

export type SuggestRequestBody = z.infer<typeof SuggestRequestSchema>;

export { createObjectSplitter, parseLine, parseObject, type ParsedLine } from "./parse";

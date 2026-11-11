import { z } from "zod";

import { KEYWORD_MAX_CHARS, KEYWORDS_MAX } from "./limits";

export { KEYWORD_MAX_CHARS, KEYWORDS_MAX };

/** What the keywords route accepts: one to four of the person's own words, and what they may use to say them. */
export const KeywordsRequestSchema = z.object({
  keywords: z.array(z.string().trim().min(1).max(KEYWORD_MAX_CHARS)).min(1).max(KEYWORDS_MAX),
  lastPartnerLine: z.string().max(1000).optional(),
  notes: z.array(z.object({ id: z.string().max(64), text: z.string().max(300) })).max(12),
  pack: z.string().max(16).optional(),
  mode: z.enum(["full", "simple", "minimal"]),
});

export type KeywordsRequest = z.infer<typeof KeywordsRequestSchema>;
export interface KeywordsResponse {
  sentences: string[];
}

/** Largest request body the route reads, in characters. */
export const KEYWORDS_BODY_MAX = 8_000;

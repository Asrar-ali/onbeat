import { z } from "zod";

export const FEEDBACK_CATEGORIES = ["problem", "idea", "other"] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const FEEDBACK_MESSAGE_MAX = 2000;

/**
 * Everything a feedback request carries, and nothing else: no conversation, notes, profile or
 * identifier. `.strict()` makes the route refuse a body with any other key.
 */
export const FeedbackSchema = z
  .object({
    message: z.string().trim().min(1).max(FEEDBACK_MESSAGE_MAX),
    category: z.enum(FEEDBACK_CATEGORIES),
    appVersion: z.string().max(40),
  })
  .strict();

export type Feedback = z.infer<typeof FeedbackSchema>;

import { z } from "zod";

import { FEEDBACK_CATEGORIES, FEEDBACK_MESSAGE_MAX } from "./limits";

export { FEEDBACK_CATEGORIES, FEEDBACK_MESSAGE_MAX };
export type { FeedbackCategory } from "./limits";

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

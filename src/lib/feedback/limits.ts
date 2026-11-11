// Apart from protocol.ts so the browser can read the limits without loading the request schema (and the schema library).
export const FEEDBACK_CATEGORIES = ["problem", "idea", "other"] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const FEEDBACK_MESSAGE_MAX = 2000;

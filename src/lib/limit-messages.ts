/**
 * What the server's guard refuses with, and what to tell the person. 429 `daily_cap` is the day's
 * allowance used up, any other 429 is the minute's, 503 `paused` is a route the operator switched off.
 * One place, so every screen says the same thing.
 */
export type Refusal = "daily_cap" | "rate_limited" | "paused";

export const LIMIT_MESSAGES: Record<Refusal, string> = {
  daily_cap: "You have used up what this can do for today. Please try again tomorrow. Typing and your saved phrases still work.",
  rate_limited: "That was a lot at once. Try again in a minute.",
  paused: "The helper is switched off right now. Talk and your phrases still work.",
};

/** Which refusal a response is, or null when it is not one. Reads the body only for a 429 or a 503. */
export async function refusalOf(res: Response): Promise<Refusal | null> {
  if (res.status !== 429 && res.status !== 503) return null;
  const error = ((await res.clone().json().catch(() => null)) as { error?: unknown } | null)?.error;
  if (res.status === 429) return error === "daily_cap" ? "daily_cap" : "rate_limited";
  return error === "paused" ? "paused" : null;
}

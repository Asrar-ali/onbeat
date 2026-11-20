/** How the app tells a person the model can't answer right now, and when to try again. One place, so every screen says the same. */
export type PauseReason = "minute" | "daily" | "busy";

export interface PauseInfo {
  reason: PauseReason;
  /** How long until a try is worthwhile, when the server knew. */
  retryAfterMs?: number;
}

/** When to try again: a day's allowance clears later today, a minute's soon. */
export function whenToTry(reason: PauseReason, retryAfterMs?: number): string {
  if (reason === "daily") return "later today";
  if (reason === "minute" && (retryAfterMs ?? 0) > 90_000) return "in a few minutes";
  return "in a minute";
}

/** The one calm sentence for suggestions being paused: a first failure, replies offline, or a short limit. The same words every time, so a person never reads two. */
export const PAUSED_FOR_A_MOMENT = "Suggestions are paused for a moment. You can still type or use your phrases.";

/** The calm notice shown with the conversation while suggestions are paused. */
export function repliesPausedNotice(reason: PauseReason, retryAfterMs?: number): string {
  if (reason === "daily") return "Suggestions are paused for now. Try again later today. You can still type or use your phrases.";
  if (reason === "minute" && (retryAfterMs ?? 0) > 90_000) return "Suggestions are paused for a few minutes. You can still type or use your phrases.";
  return PAUSED_FOR_A_MOMENT;
}

/** Ask OnBeat's answer when the model can't help. */
export function askPausedMessage(reason: PauseReason, retryAfterMs?: number): string {
  return `OnBeat can't answer right now. Please try again ${whenToTry(reason, retryAfterMs)}. Typing and your phrases still work.`;
}

export const ASK_TOO_LONG = "That was too much for OnBeat to read at once. Try a shorter message.";

/** Keywords: the sentences can't be made, the words still can be said. */
export function keywordsPausedMessage(reason: PauseReason, retryAfterMs?: number): string {
  return `Sentences are paused. Try again ${whenToTry(reason, retryAfterMs)}. You can say your words as they are.`;
}

/** Reads the server's 503 `{error:"unavailable", reason, retryAfterSec}`. Null when the answer is not one, or says nothing of why. */
export async function pauseOf(res: Response): Promise<PauseInfo | null> {
  if (res.status !== 503) return null;
  const body = (await res.clone().json().catch(() => null)) as { error?: unknown; reason?: unknown; retryAfterSec?: unknown } | null;
  if (body?.error !== "unavailable") return null;
  const reason: PauseReason | null = body.reason === "minute" || body.reason === "daily" || body.reason === "busy" ? body.reason : null;
  if (!reason) return null;
  const sec = typeof body.retryAfterSec === "number" && Number.isFinite(body.retryAfterSec) ? body.retryAfterSec : undefined;
  return { reason, ...(sec ? { retryAfterMs: sec * 1000 } : {}) };
}

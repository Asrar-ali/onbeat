import type { ChatMessage } from "@/lib/suggest/prompt";
import { groqExtraBody, retryAfterMs, type ProviderCooldown } from "./providers";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

export interface ClaimCheckInput {
  reply: string;
  notes: string[];
  partnerSaid: string;
  typed: string;
  contextLine: string;
  phrases: string[];
}

export const DEFAULT_CLAIM_CHECK_MODEL = "openai/gpt-oss-20b";

/** One word fits in 3 tokens when reasoning is off; gpt-oss always reasons a little first. */
export function claimCheckMaxTokens(model: string): number {
  return model.startsWith("openai/gpt-oss") ? 64 : 3;
}

export type ClaimVerdict = "ok" | "invented" | "unknown";

export function claimCheckMessages(c: ClaimCheckInput): ChatMessage[] {
  const list = (xs: string[]) => (xs.length ? xs.map((x) => `- ${x}`).join("\n") : "(none)");
  const lines = [
    `Reply: "${c.reply}"`,
    `Situation: ${c.contextLine}`,
    `The other person said: "${c.partnerSaid}"`,
    `The person typed: "${c.typed}"`,
    "Facts about the person:",
    list(c.notes),
    "Things the person has said before:",
    list(c.phrases),
    "",
    "Does the reply state anything about the person that none of the above backs: what they did, have, feel, want, plan or prefer, or a name, place, number, day or time?",
    "Politeness, yes or no, agreeing, declining and questions are fine.",
    "Answer with one word: ok or invented.",
  ];
  return [
    { role: "system", content: "You check replies for a communication aid. You answer with one word." },
    { role: "user", content: lines.join("\n") },
  ];
}

/** Reads the one-word answer: only the whole word "invented" counts, and "not invented" is ok. */
export function parseVerdict(answer: string): ClaimVerdict {
  const text = answer.toLowerCase();
  if (/\bnot\s+invented\b/.test(text)) return "ok";
  if (/\binvented\b/.test(text)) return "invented";
  if (/\bok\b/.test(text)) return "ok";
  return "unknown";
}

/**
 * Asks a small, fast model whether a reply states something about the person that
 * the sources don't back. Any error, timeout or unclear answer is "unknown", so a
 * slow or failing checker never hides replies (quality pass spec 4.5).
 * `cooldown`: shared across requests; after a 429 the check is skipped for the
 * provider's Retry-After (30 s if missing, at most 5 minutes) and replies pass unchecked.
 */
export async function checkReply(
  input: ClaimCheckInput,
  opts: { apiKey: string | undefined; model?: string; timeoutMs?: number; fetchImpl?: typeof fetch; cooldown?: ProviderCooldown },
): Promise<ClaimVerdict> {
  if (!opts.apiKey || opts.cooldown?.isCooling("groq")) return "unknown";
  const fetchImpl = opts.fetchImpl ?? fetch;
  const model = opts.model ?? process.env.CLAIM_CHECK_MODEL ?? DEFAULT_CLAIM_CHECK_MODEL;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 600);
  try {
    const res = await fetchImpl(GROQ_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${opts.apiKey}` },
      body: JSON.stringify({
        model,
        messages: claimCheckMessages(input),
        temperature: 0,
        max_tokens: claimCheckMaxTokens(model),
        ...groqExtraBody(model),
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      if (res.status === 429) opts.cooldown?.block("groq", retryAfterMs(res.headers.get("retry-after")));
      return "unknown";
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    return parseVerdict(data.choices?.[0]?.message?.content ?? "");
  } catch {
    return "unknown";
  } finally {
    clearTimeout(timer);
  }
}

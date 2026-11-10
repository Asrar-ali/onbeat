import { adaptation } from "@/harness/ability/capacity";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { completeText, rankedFor, type RouterTask } from "@/harness/router";
import { healthTerm } from "@/lib/suggest/health-terms";
import type { ChatMessage } from "@/lib/suggest/prompt";
import { tokenize } from "@/lib/text";
import { providerConfigs, type ProviderCooldown } from "@/lib/server/providers";
import { meaningGuard } from "./meaning-guard";
import type { KeywordsRequest } from "./protocol";

/** Keywords come from a person's typing, so they are one line each and nothing more. */
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

export function buildKeywordMessages(body: KeywordsRequest, wanted: number, maxWords: number): ChatMessage[] {
  const keywords = body.keywords.map((k) => `- ${oneLine(k)}`).join("\n");
  const notes = body.notes.length ? body.notes.map((n) => `- ${oneLine(n.text)}`).join("\n") : "(none)";
  const partner = oneLine(body.lastPartnerLine ?? "").slice(-300);
  const prompt = [
    "A person with aphasia picked a few words. Turn them into full sentences the person can say out loud. The person chooses one, so each must mean what the words mean and nothing more.",
    "",
    "Rules:",
    `- Write ${wanted} different sentences, first person, as the person. Each is one sentence of at most ${maxWords} words, plain and natural.`,
    "- Use the person's own words. Keep their meaning.",
    "- Never add a negation (no, not, never, n't) unless one of the words is a negation.",
    "- Never add a number, a time, a day, a date, a name, a medicine or a part of the body that is not in the words or the notes.",
    "- Do not guess at feelings, reasons or plans. Do not ask a question unless a word asks one.",
    "- If the other person just spoke, the sentences may answer them, but only with the person's words.",
    "",
    'Output format: one JSON object and nothing else. No markdown. {"sentences": ["...", "..."]}',
    "",
    "The person's words:",
    keywords,
    "",
    "What the other person just said:",
    partner || "(nothing)",
    "",
    "Notes the person wrote about themselves (use a detail only if a word needs it):",
    notes,
  ].join("\n");
  return [
    { role: "system", content: "You turn a few key words into short first-person sentences for a person with aphasia. Follow the output format exactly." },
    { role: "user", content: prompt },
  ];
}

/** The sentences in model output: a JSON object or array of strings, or else one sentence per line. */
export function parseSentences(output: string): string[] {
  const text = output.trim();
  const fromJson = (raw: unknown): string[] | null => {
    const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? (raw as { sentences?: unknown }).sentences : null;
    return Array.isArray(list) ? list.filter((s): s is string => typeof s === "string") : null;
  };
  for (const [open, close] of [["{", "}"], ["[", "]"]] as const) {
    const start = text.indexOf(open);
    const end = text.lastIndexOf(close);
    if (start < 0 || end <= start) continue;
    try {
      const found = fromJson(JSON.parse(text.slice(start, end + 1)));
      if (found) return found;
    } catch {
      // Not JSON; try the next shape.
    }
  }
  return text
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((l) => l && !l.startsWith("```") && !/^[{}[\]]/.test(l));
}

const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** The sentence has every word of every keyword, as typed (case aside): no word is left out and none is swapped for another form. */
export function hasEveryKeyword(sentence: string, keywords: string[]): boolean {
  const words = tokenize(sentence);
  return keywords.every((k) => {
    const run = tokenize(k);
    if (!run.length) return true;
    return words.some((_, i) => run.every((w, j) => words[i + j] === w));
  });
}

/** The keywords as one line, each its own short sentence: "Night. Stiff. Not pain." Adds no word. */
export function joinKeywords(keywords: string[]): string {
  return keywords
    .map((k) => oneLine(k).replace(/[.!?]+$/, ""))
    .filter(Boolean)
    .map((k) => `${k[0].toUpperCase()}${k.slice(1)}.`)
    .join(" ");
}

/** Cleaned sentences that fit the word limit and pass the meaning guard, no repeats, at most `limit`. */
export function keepSentences(candidates: string[], keywords: string[], notes: string[], limit: number, maxWords: number): string[] {
  const kept: string[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const sentence = oneLine(candidate).replace(/^["'“”]+|["'“”]+$/g, "").trim();
    if (!sentence || wordCount(sentence) > maxWords) continue;
    if (!hasEveryKeyword(sentence, keywords)) continue;
    const key = sentence.toLowerCase().replace(/[^\p{L}\d' ]/gu, "").trim();
    if (!key || seen.has(key)) continue;
    if (!meaningGuard(sentence, keywords, notes).ok) continue;
    seen.add(key);
    kept.push(/[.!?]$/.test(sentence) ? sentence : `${sentence}.`);
    if (kept.length >= limit) break;
  }
  return kept;
}

export interface ExpandDeps {
  env?: NodeJS.ProcessEnv;
  cooldown: ProviderCooldown;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/** The router task to use: keywords.expand, or reply.fast when no model is ranked for it. */
function pickEntries(body: KeywordsRequest, deps: ExpandDeps): { task: RouterTask; entries: ReturnType<typeof rankedFor> } {
  const env = deps.env ?? process.env;
  // A health word in the keywords makes the answer matter more; a tired person needs the quick one.
  const hints = { lowEnergy: body.mode === "minimal", health: body.keywords.some((k) => tokenize(k).some((w) => healthTerm(w) !== undefined)) };
  const entries = rankedFor("keywords.expand", env, deps.cooldown, hints);
  return entries.length ? { task: "keywords.expand", entries } : { task: "reply.fast", entries: rankedFor("reply.fast", env, deps.cooldown, hints) };
}

/**
 * Up to as many sentences as the capacity mode shows, each at most its word limit, built from the
 * person's keywords. A sentence that adds negation, a number, a name, a health term or a date is
 * dropped, as is one that leaves out a picked word; when none is left, the keywords joined as one line. Throws AllProvidersFailedError when no model answers.
 */
export async function expandKeywords(body: KeywordsRequest, deps: ExpandDeps): Promise<string[]> {
  const { options, maxReplyWords } = adaptation(body.mode, DEFAULT_ABILITY);
  const { task, entries } = pickEntries(body, deps);
  // Ask for one more than is shown: the guard may drop one.
  const { text } = await completeText(task, buildKeywordMessages(body, options + 1, maxReplyWords), {
    entries,
    env: deps.env,
    configs: providerConfigs(deps.env),
    cooldown: deps.cooldown,
    fetchImpl: deps.fetchImpl,
    signal: deps.signal,
    maxTokens: 300,
    temperature: 0.4,
  });
  const kept = keepSentences(parseSentences(text), body.keywords, body.notes.map((n) => n.text), options, maxReplyWords);
  // Nothing the model wrote keeps every picked word: the words themselves, as one line, are the only safe offer.
  const joined = joinKeywords(body.keywords);
  return kept.length || !joined || wordCount(joined) > maxReplyWords ? kept : [joined];
}

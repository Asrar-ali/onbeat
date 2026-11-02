import type { ChatMessage } from "@/lib/suggest/prompt";
import { guardReply, HOLD_ON_REPLY } from "@/lib/suggest/guard";
import { validateReply } from "@/lib/suggest/validate";
import { parseVerdict, type ClaimVerdict } from "@/lib/server/claim-check";

/**
 * The checks around a tool: before it runs (is the text safe to say, does it add health facts,
 * did its words come from untrusted text) and after (the receipt). They are code, not prompt text.
 */

/** Shortest run of characters that counts as copied from untrusted text. */
export const COPY_WINDOW = 12;

const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

function windows(text: string, into: Set<string>): Set<string> {
  const t = normalize(text);
  for (let i = 0; i + COPY_WINDOW <= t.length; i++) into.add(t.slice(i, i + COPY_WINDOW));
  return into;
}

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (value && typeof value === "object") for (const v of Object.values(value)) strings(v, out);
  return out;
}

/** What the person wrote themselves, and what came from a document or another person. */
export interface Trust {
  user: string[];
  untrusted: string[];
  /** The person's notes: a phone number in them is theirs to use. */
  known?: string[];
}

/** The digits of each phone-like run in `text` ("+1 (555) 010-0100" is "15550100100"). */
function phoneDigits(texts: string[]): string[] {
  return texts.flatMap((t) => [...t.matchAll(/\+?\d[\d\s().-]*\d|\d/g)].map((m) => m[0].replace(/\D/g, "")));
}

/** True when the recipient's number appears in untrusted text but not in what the person typed or their notes. */
function untrustedRecipient(args: unknown, trust: Trust): boolean {
  const to = args && typeof args === "object" ? (args as { to?: unknown }).to : undefined;
  // An email address: the same test, on the address itself.
  if (typeof to === "string" && to.includes("@")) {
    const address = to.trim().toLowerCase();
    const mentions = (texts: string[]) => texts.some((t) => t.toLowerCase().includes(address));
    return mentions(trust.untrusted) && !mentions([...trust.user, ...(trust.known ?? [])]);
  }
  const digits = typeof to === "string" ? to.replace(/\D/g, "") : "";
  if (digits.length < 3) return false;
  // The same number, give or take a country code in front.
  const same = (r: string) => r === digits || (Math.min(r.length, digits.length) >= 7 && (r.endsWith(digits) || digits.endsWith(r)));
  const has = (runs: string[]) => runs.some(same);
  return has(phoneDigits(trust.untrusted)) && !has(phoneDigits([...trust.user, ...(trust.known ?? [])]));
}

/**
 * True when any string in `args` shares a run of 12 or more characters (any case, spaces folded) with
 * untrusted text that the person did not also type themselves, or when the recipient's phone number
 * (`to`, digits only) comes from untrusted text and not from the person or their notes.
 */
export function untrustedOrigin(args: unknown, trust: Trust): boolean {
  if (!trust.untrusted.length) return false;
  if (untrustedRecipient(args, trust)) return true;
  const outside = new Set<string>();
  for (const t of trust.untrusted) windows(t, outside);
  const own = new Set<string>();
  for (const t of trust.user) windows(t, own);
  for (const s of strings(args)) {
    for (const w of windows(s, new Set())) if (outside.has(w) && !own.has(w)) return true;
  }
  return false;
}

export const UNTRUSTED_WARNING = "Check this first: some of these words came from a document or another person, not from you.";

/** What backs a line the person will say: their notes, what they typed, what the other person just said. */
export interface SpokenSources {
  notes: { id: string; text: string }[];
  userTexts: string[];
  partnerSaid: string;
}

export type HookResult = { ok: true } | { ok: false; reason: string };

const SAID_ID = "\u0000said";

/**
 * The reply guard for text the person will say or send: the same checks /api/suggest's replies get
 * (guardReply for a health, identity or consent question; validateReply for a name, number, day,
 * medication, dose or body part nothing backs). Every note sent counts as cited.
 */
export function checkSpoken(text: string, src: SpokenSources, maxWords?: number): HookResult {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (maxWords && words > maxWords) return { ok: false, reason: `It is ${words} words long. Keep each line to ${maxWords} words or fewer.` };
  const notes = new Map(src.notes.map((n) => [n.id, n.text]));
  const noteIds = [...notes.keys()];
  // What the person told the agent is a request, not their answer, so it backs a reply only the way
  // a note does: by speaking to the question asked.
  const said = new Map(notes).set(SAID_ID, src.userTexts.join("\n"));
  const guarded = guardReply({ text, noteIds: [...noteIds, SAID_ID] }, { partnerSaid: src.partnerSaid, typed: "", notes: said });
  if (guarded.text === HOLD_ON_REPLY && text !== HOLD_ON_REPLY) {
    return { ok: false, reason: "It answers a question about health or who the person is with nothing behind it. Ask the person first." };
  }
  const valid = validateReply({ text, noteIds }, { notes, partnerSaid: src.partnerSaid, typed: src.userTexts.join("\n") });
  if (!valid.ok) return { ok: false, reason: `It says "${valid.detail}", which is not in the notes or what the person said. Ask them instead of guessing.` };
  return { ok: true };
}

/** Situations where a second model checks drafts for health facts. */
export const HEALTH_PACKS: ReadonlySet<string> = new Set(["doctor", "physio", "pharmacy"]);

/**
 * The agent.check question: does the draft state a new health fact about the person? One word back.
 * Small local models call almost anything "invented" when asked loosely, so the question is narrow
 * and comes with examples.
 */
export function healthCheckMessages(draft: string, src: SpokenSources): ChatMessage[] {
  const facts = [...src.notes.map((n) => n.text), ...src.userTexts];
  return [
    { role: "system", content: "You compare a draft with known facts about a person. You answer with one word: ok or invented." },
    {
      role: "user",
      content: [
        "Known facts about the person:",
        facts.length ? facts.map((f) => `- ${f}`).join("\n") : "- (none)",
        "",
        'Answer "invented" only if the draft states a new health fact about the person that the known facts do not contain:',
        "a symptom, pain, injury, fall, problem with a body part, medication, dose, allergy, test result or diagnosis.",
        'Questions, requests, greetings, asking for time or help, and facts already known are "ok".',
        "",
        "Examples:",
        'Draft: "Please give me time to answer." -> ok',
        'Draft: "Can we work on my balance?" -> ok',
        'Draft: "My ankle is swollen." (not in the facts) -> invented',
        'Draft: "I get dizzy when I stand up." (not in the facts) -> invented',
        "",
        `Draft: "${draft}" ->`,
      ].join("\n"),
    },
  ];
}

/** Runs the health check with `ask` (a model call). Any failure is "unknown", which lets the draft through. */
export async function checkHealthFacts(draft: string, src: SpokenSources, ask: (messages: ChatMessage[]) => Promise<string>): Promise<ClaimVerdict> {
  try {
    return parseVerdict(await ask(healthCheckMessages(draft, src)));
  } catch {
    return "unknown";
  }
}

export const HEALTH_REJECTED = "It adds a health detail that is not in the notes or what the person said. Use only what they told you, or ask them.";

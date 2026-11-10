import { asTyped, symptomOf } from "@/harness/policy/grounding";
import { normalize, tokenize } from "@/lib/text";

/** Shown on a draft card when none of the model's own sentences could be kept. */
export const NO_DRAFT = "I could not make a draft from these words. Edit your line or type a new one.";

const FEELING = /^(?:feel|feels|feeling|felt|sad|happy|scared|worried|worry|concerned|anxious|afraid|upset|angry|frustrated|sorry|nervous|lonely|stressed|unwell|ill|awful|terrible|miserable)$/;
const TIME = /^(?:\d[\d:.]*|am|pm|today|tonight|tomorrow|yesterday|morning|afternoon|evening|night|nights|week|weeks|month|months|day|days|hour|hours|ago|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|june|july|august|september|october|november|december|since|until|always|never|lately|recently)$/;

/** The person's last turn, if it can stand as the first line of a draft: it must say something. */
export function lastTurn(userTexts: string[]): string | undefined {
  const last = userTexts.at(-1)?.trim();
  return last && tokenize(last).some((w) => w.length > 2 && !/^(?:yes|yeah|yep|the|and|please|thanks|thank|okay|not|you)$/.test(w)) ? last : undefined;
}

const VERBS = "text|message|tell|send|email|call|share|save|remember|note|write|remind|draft|ask";
const WITH_RECIPIENT = new Set(["text", "message", "tell", "send", "email", "call", "ask", "remind"]);
const INSTRUCTION = new RegExp(String.raw`^(?:(?:please|can you(?:\s+help me)?|could you(?:\s+help me)?|help me|i want to|i need to|i'd like to|i would like to)\s+)*(${VERBS})\b\s*([\s\S]*)$`, "i");
const CONFIRM = /^(?:yes|yeah|yep|okay|ok|sure|go ahead|please do|do it|that's fine|that’s fine|sounds good|nope|no)\b[\s,.!]*/i;
const FILLER = new Set(["please", "thanks", "thank", "you", "it", "that", "go", "ahead", "do", "fine", "sounds", "good", "then", "now", "thats"]);
/** The whole turn is a command ("make the script", "do it please"): a verb and an artefact, nothing else, not a question. "Do my exercises make it worse?" is not one. */
const COMMAND = new RegExp(String.raw`^(?:please\s+)?(?:make|create|prepare|build|start|do|write|draft|save)\s+(?:it|that|this|one|(?:the|a|my)\s+(?:script|note|notes|phrase|message|list|draft|card|reminder|sheet))(?:\s+(?:please|now))?[\s.!]*$`, "i");
const POSSESSIVE = new RegExp(String.raw`^(?:to\s+)?(?:my|the|our|his|her|your)\s+\S+(?:\s+(?:to say\s+|saying\s+)?([\s\S]*))?$`, "i");
const NAMED = new RegExp(String.raw`^(?:to\s+)?\S+(?:\s+(?:to say\s+|saying\s+)?([\s\S]*))?$`, "i");

/**
 * A turn that tells OnBeat what to do ("/share ...", "text my daughter I'm late", "remember I take ...")
 * is an instruction, not words to send. `content` is what comes after the recipient / "that" / ":",
 * if anything does. Null for a turn that is not an instruction.
 */
export function instructionOf(turn: string): { content?: string } | null {
  const t = turn.trim();
  let content: string | undefined;
  if (t.startsWith("/")) {
    content = /^\/\S*\s*([\s\S]*)$/.exec(t)?.[1];
  } else {
    // An answer to OnBeat ("yes", "no thanks", "ok go ahead") or a command ("yes make the script") says nothing of its own.
    let rest = t;
    let answered = false;
    for (let m = CONFIRM.exec(rest); m; m = CONFIRM.exec(rest)) {
      rest = rest.slice(m[0].length);
      answered = true;
    }
    if (answered && (!rest || !tokenize(rest).some((w) => !FILLER.has(w)))) return {};
    if (COMMAND.test(rest)) return {};
    if (answered) return null;
    const m = INSTRUCTION.exec(rest);
    if (!m) return null;
    const [verb, tail] = [m[1].toLowerCase(), m[2].trim()];
    if (tail.includes(":")) content = tail.slice(tail.indexOf(":") + 1);
    else if (/\bthat\b/i.test(tail)) content = tail.slice(tail.search(/\bthat\b/i) + 4);
    else if (WITH_RECIPIENT.has(verb)) content = (POSSESSIVE.exec(tail) ?? NAMED.exec(tail))?.[1];
    else content = tail;
  }
  content = content?.replace(/^\s*(?:that\s+)?/i, "").trim();
  return { ...(content && tokenize(content).length ? { content } : {}) };
}

/**
 * The first line of a draft. When the last turn only answers or commands ("yes make the script"), the lead is the most
 * recent earlier turn that says something, and the card offers it unticked as "You said this earlier". A plain last turn leads whole (it is the person's, ticked by the gate).
 * An instruction never does: what follows the recipient leads instead (unticked, the gate sees it is not
 * a whole turn), or with nothing to take, the typed words stay as they are, unticked (`instruction`).
 */
export function leadOf(userTexts: string[]): { lead: string; instruction: boolean; empty: boolean; earlier?: boolean } | undefined {
  const typed = lastTurn(userTexts);
  const last = userTexts.at(-1)?.trim();
  const ins = typed ? instructionOf(typed) : last ? instructionOf(last) : null;
  if (typed && !ins) return { lead: typed, instruction: false, empty: false };
  if (!typed && !ins) return undefined;
  if (ins?.content) return { lead: ins.content, instruction: true, empty: false };
  // Nothing of its own to say ("yes make the script"): the lead is the person's most recent earlier turn that says something.
  const before = userTexts.slice(0, -1);
  for (let i = before.length - 1; i >= 0; i--) {
    const e = lastTurn(before.slice(0, i + 1));
    if (e && !instructionOf(e)) return { lead: e, instruction: false, empty: false, earlier: true };
  }
  return typed ? { lead: typed, instruction: true, empty: true } : undefined;
}

/** The last turn is an instruction and this line is exactly it: it is not words to say or send. */
export function isInstructionLine(line: string, userTexts: string[]): boolean {
  const typed = lastTurn(userTexts);
  return !!typed && !!instructionOf(typed) && asTyped(line) === asTyped(typed);
}

/**
 * True when a model sentence states a symptom, a feeling or a time the person did not give (typed
 * or in their notes). Such a sentence is dropped from a draft, never offered even unticked.
 */
export function statesUntyped(sentence: string, backing: string[]): boolean {
  const known = new Set(backing.flatMap((t) => tokenize(t)));
  const knownFamilies = new Set([...known].flatMap((w) => symptomOf(w) ?? []));
  return tokenize(sentence).some((w) => {
    if (known.has(w)) return false;
    const fam = symptomOf(w);
    if (fam) return !knownFamilies.has(fam);
    return FEELING.test(w) || TIME.test(w);
  });
}

const sameLine = (a: string, b: string) => asTyped(a) === asTyped(b) || normalize(a).trim() === normalize(b).trim();

/** The model's lines without the lead and without what states an untyped symptom, feeling or time. */
function survivorsOf(model: string[], lead: string, sources: string[]) {
  const survivors: string[] = [];
  let dropped = 0;
  for (const s of model) {
    if (sameLine(s, lead)) continue;
    if (statesUntyped(s, sources)) dropped++;
    else survivors.push(s);
  }
  return { survivors, dropped };
}

/** The separator between the person's lead and the model's sentences: a line of its own. */
const BREAK = "\n";

/**
 * A draft as the lead first (see leadOf), a line of its own, then the model's sentences that survive.
 * `dropped` is how many model sentences were removed; `kept` how many survive.
 */
export function ownDraft(text: string, split: (t: string) => string[], userTexts: string[], backing: string[]): { text: string; dropped: number; kept: number } {
  const led = leadOf(userTexts);
  if (!led) return { text, dropped: 0, kept: 0 };
  let rest = text.trim();
  // Idempotent: a draft that already starts with the lead has it taken off first.
  if (rest.startsWith(led.lead + BREAK)) rest = rest.slice(led.lead.length + 1);
  else if (sameLine(rest.slice(0, led.lead.length), led.lead) && rest.length >= led.lead.length) rest = rest.slice(led.lead.length).replace(/^[\s.!]+/, "");
  const { survivors, dropped } = survivorsOf(split(rest), led.lead, [...userTexts, ...backing]);
  return { text: [led.lead, survivors.join(" ")].filter(Boolean).join(BREAK), dropped, kept: survivors.length };
}

/** The lines of an own-first draft: the lead whole, then each later sentence. */
export function draftLines(text: string, split: (t: string) => string[], userTexts: string[]): string[] {
  const led = leadOf(userTexts);
  if (led && text.startsWith(led.lead + BREAK)) return [led.lead, ...split(text.slice(led.lead.length + 1).trim())];
  if (led && text === led.lead) return [led.lead];
  return split(text);
}

/** Lines joined into one message: each its own sentence, so the person's unpunctuated turn is not run into the next. */
export function joinLines(lines: string[]): string {
  if (lines.length <= 1) return lines[0] ?? "";
  return lines.map((l) => (/[.!?…:;)"']$/.test(l) ? l : `${l}.`)).join(" ");
}

/**
 * A list of lines (a script) with the lead first and the model's lines that survive. A lead too long to
 * say as a line stands alone, and the model's lines go.
 */
export function ownLines(lines: string[], userTexts: string[], backing: string[], maxWords: number): { lines: string[]; dropped: number; kept: number } {
  const led = leadOf(userTexts);
  if (!led) return { lines, dropped: 0, kept: 0 };
  // A lead too long to say as a line: the typed turn alone, as one editable line the person cuts down
  // (it is not ticked, see reviewLines), and the model's lines are dropped. The notice says so.
  if (led.lead.split(/\s+/).filter(Boolean).length > maxWords) return { lines: [led.earlier ? led.lead : (lastTurn(userTexts) ?? led.lead)], dropped: Math.max(1, lines.length), kept: 0 };
  const { survivors, dropped } = survivorsOf(lines, led.lead, [...userTexts, ...backing]);
  return { lines: [led.lead, ...survivors], dropped, kept: survivors.length };
}

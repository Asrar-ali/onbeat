import type { z } from "zod";
import type { Handoff, ToolContext, ToolDef } from "@/harness/agent/types";
import { groundLine, titleFromPerson, type GroundSources, type ReviewLine } from "@/harness/policy/grounding";
import { HEALTH_PACKS, type SpokenSources } from "@/harness/policy/hooks";
import { loadSkill } from "@/harness/skills";
import { PHONE } from "@/lib/phone";
import { lastTurn, leadOf } from "./own-draft";
import { draftLines, isInstructionLine, joinLines, NO_DRAFT, ownDraft, ownLines } from "./own-draft";
import { registerTool } from "./registry";
import {
  HandoffShareArgs,
  MessageDraftArgs,
  NotesProposeArgs,
  NotesSearchArgs,
  PhraseSaveArgs,
  ScriptPrepareArgs,
  SkillLoadArgs,
} from "./schemas";

/** A tool failing in a way the model and the person may be told about. Other errors are reported plainly. */
export class ToolError extends Error {}

export const short = (text: string, max = 80) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

/** What backs a line: the person's own saved words (first, so a later turn wins a tie), what they typed, their notes. */
export const groundSources = (ctx: ToolContext): SpokenSources & GroundSources => ({ notes: ctx.notes, userTexts: [...(ctx.ownWords ?? []), ...ctx.userTexts], partnerSaid: ctx.partnerSaid });

/**
 * Each line tagged by where it came from: the person's words, their notes, or OnBeat. In a health pack
 * a line that passes is also put to the agent.check pass, and one it calls invented counts as added.
 */
export async function reviewLines(lines: string[], ctx: ToolContext, opts?: { maxWords?: number }): Promise<ReviewLine[]> {
  const health = !!ctx.pack && HEALTH_PACKS.has(ctx.pack) && !!ctx.checkHealth;
  return Promise.all(
    lines.map(async (text): Promise<ReviewLine> => {
      // What the person told OnBeat to do ("text my daughter") is never words to say or send: not ticked.
      if (isInstructionLine(text, ctx.userTexts)) return { text, source: "added", detail: "instruction" };
      // The person's own turn, but too long to say as one line: they cut it down first, so it is not ticked.
      if (opts?.maxWords !== undefined && text.split(/\s+/).filter(Boolean).length > opts.maxWords) return { text, source: "added", detail: "long" };
      // The person's earlier turn, led because their last one only answered OnBeat: theirs, but never ticked.
      const led = leadOf(ctx.userTexts);
      if (led?.earlier && text === led.lead) return { text, source: "earlier" };
      const line = groundLine(text, groundSources(ctx));
      if (line.source === "added" || !health) return line;
      return (await ctx.checkHealth!(text)) === "invented" ? { text, source: "added", detail: "a health detail" } : line;
    }),
  );
}

/** The lines the person kept. None kept is nothing to save. */
export function keptLines(kept: string[]): string[] {
  const lines = kept.map((l) => l.trim()).filter(Boolean);
  if (!lines.length) throw new ToolError("The person kept none of these lines, so nothing was saved.");
  return lines;
}

/** Most lines a card shows: the kept-line index the server accepts stops at 30. */
export const MAX_LINES = 30;

/** A message as lines for the card: one sentence (or written line) each; past 30, the rest is one last line. */
export function sentences(text: string): string[] {
  const all = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  return all.length <= MAX_LINES ? all : [...all.slice(0, MAX_LINES - 1), all.slice(MAX_LINES - 1).join(" ")];
}

/** A draft whose first line is the person's own last turn, whole; model sentences that state what they did not say are dropped. */
const backing = (ctx: ToolContext) => [...(ctx.ownWords ?? []), ...ctx.notes.map((n) => n.text)];
export const ownFirst = (text: string, ctx: ToolContext) => ownDraft(text, sentences, ctx.userTexts, backing(ctx));
const ownScript = (lines: string[], ctx: ToolContext) => ownLines(lines, ctx.userTexts, backing(ctx), ctx.maxReplyWords);
const one = (t: string) => (t.trim() ? [t.trim()] : []);
const noDraft = (d: { dropped: number; kept: number }, ctx: ToolContext) => {
  const empty = leadOf(ctx.userTexts)?.empty;
  return (d.dropped > 0 || empty) && d.kept === 0 ? NO_DRAFT : undefined;
};
const draftNotice = (text: string, ctx: ToolContext) => noDraft(ownFirst(text, ctx), ctx);
const draftWith = <A extends { text: string }>(a: A, kept: string[]): A => ({ ...a, text: joinLines(keptLines(kept)) });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * "My script, 9 Nov": a plain script title that still tells one script from another, on the person's
 * clock (the browser's localNow). Without it, plain "My script": never the server's clock.
 */
export function datedScriptTitle(ctx: ToolContext): string {
  const m = ctx.localNow ? /^\d{4}-(\d{2})-(\d{2})/.exec(ctx.localNow) : null;
  return m ? `My script, ${Number(m[2])} ${MONTHS[Number(m[1]) - 1]}` : "My script";
}
const DATED_SCRIPT = /^my script(?:,? \d{1,2} [a-z]{3,9})?\.?$/i;

/**
 * A label (a script's or message's title) is kept only if it is an unbroken run of words from one
 * clause the person typed (or their saved words) with no negation, modal or question in that clause;
 * otherwise it is replaced by a plain one, so no words of OnBeat's ride along unticked. A title the
 * model wrote in the plain dated form is replaced too (its date is not the person's), unless it is
 * exactly the plain title for today. Gives the same answer twice.
 */
export function plainTitle(title: string, fallback: string, ctx: ToolContext): string {
  if (title === fallback) return title;
  if (DATED_SCRIPT.test(title.trim())) return fallback;
  return titleFromPerson(title, groundSources(ctx).userTexts) ? title : fallback;
}

/** Refuses a line too long to say. */
export function checkWords(lines: string[], max: number): void {
  for (const [i, line] of lines.entries()) {
    const words = line.split(/\s+/).filter(Boolean).length;
    if (words > max) throw new ToolError(`Line ${i + 1}: It is ${words} words long. Keep each line to ${max} words or fewer.`);
  }
}

function inBrowser(name: string) {
  return async (): Promise<never> => {
    throw new Error(`${name} runs in the browser`);
  };
}

const notesSearch: ToolDef<z.infer<typeof NotesSearchArgs>, never> = {
  name: "notes.search",
  description: "Search the person's own notes (people, places, health, routines). Use it before asking something the notes may already say.",
  tier: "read",
  where: "client",
  args: NotesSearchArgs,
  run: inBrowser("notes.search"),
};

const notesPropose: ToolDef<z.infer<typeof NotesProposeArgs>, never> = {
  name: "notes.propose",
  description:
    "Suggest a new note for the person to keep, in their own words. It is saved only if they agree. Words they did not give are marked Added by OnBeat and are not saved unless they tick them.",
  tier: "local",
  where: "client",
  args: NotesProposeArgs,
  normalize: (a, ctx) => ({ ...a, text: ownFirst(a.text, ctx).text }),
  lines: (a, ctx) => draftLines(a.text, one, ctx?.userTexts ?? []),
  notice: (a, ctx) => draftNotice(a.text, ctx),
  withLines: draftWith,
  run: inBrowser("notes.propose"),
  summary: (a) => `Add a note: "${short(a.text)}"`,
  preview: (a) => a.text,
};

const phraseSave: ToolDef<z.infer<typeof PhraseSaveArgs>, never> = {
  name: "phrase.save",
  description:
    "Save a line to the person's quick phrases so it is one tap away next time. A phrase with words they did not give is marked Added by OnBeat and is not saved unless they tick it.",
  tier: "local",
  where: "client",
  args: PhraseSaveArgs,
  normalize: (a, ctx) => ({ ...a, text: ownFirst(a.text, ctx).text }),
  lines: (a, ctx) => draftLines(a.text, one, ctx?.userTexts ?? []),
  notice: (a, ctx) => draftNotice(a.text, ctx),
  withLines: draftWith,
  run: inBrowser("phrase.save"),
  summary: (a) => `Save "${short(a.text)}" to your phrases.`,
  preview: (a) => a.text,
};

const skillLoad: ToolDef<z.infer<typeof SkillLoadArgs>, { name: string; text: string }> = {
  name: "skill.load",
  description: "Load a step-by-step guide (a skill) by name, from the list of skills.",
  tier: "read",
  where: "server",
  args: SkillLoadArgs,
  async run({ name }) {
    const text = loadSkill(name);
    if (text === null) throw new ToolError(`There is no skill called "${short(name, 40)}".`);
    return { name, text };
  },
};

const messageDraft: ToolDef<z.infer<typeof MessageDraftArgs>, { text: string; to?: string }> = {
  name: "message.draft",
  description:
    "Draft a message or a written answer for the person to check, from their own words. It is not sent. Sentences they did not give are marked Added by OnBeat and are left out unless they tick them.",
  tier: "draft",
  where: "server",
  args: MessageDraftArgs,
  normalize: (a, ctx) => ({ ...a, text: ownFirst(a.text, ctx).text }),
  lines: (a, ctx) => draftLines(a.text, sentences, ctx?.userTexts ?? []),
  notice: (a, ctx) => draftNotice(a.text, ctx),
  withLines: draftWith,
  async run(args) {
    return args.to ? { text: args.text, to: args.to } : { text: args.text };
  },
};

const scriptPrepare: ToolDef<z.infer<typeof ScriptPrepareArgs>, never> = {
  name: "script.prepare",
  description:
    "Prepare short lines the person can say one by one, in order (at an appointment, on a call), made from their own words. The person ticks the lines to keep; a line with words they did not give is marked Added by OnBeat and is not saved unless they tick it.",
  tier: "local",
  where: "client",
  args: ScriptPrepareArgs,
  // A title the person didn't give becomes "My script".
  normalize: (a, ctx) => ({ ...a, title: plainTitle(a.title, datedScriptTitle(ctx), ctx), lines: ownScript(a.lines, ctx).lines }),
  // A line too long to say is refused (again after the person edits it); the rest are tagged, never silently saved.
  async precheck(args, ctx, phase) {
    // A proposal may hold the person's own turn too long to say (they shorten it on the card); what they keep may not.
    const typed = lastTurn(ctx.userTexts);
    const lines = phase === "propose" ? args.lines.filter((l) => !typed || l !== typed) : args.lines;
    checkWords(lines, ctx.maxReplyWords);
  },
  lines: (a) => a.lines,
  notice: (a, ctx) => noDraft(ownScript(a.lines, ctx), ctx),
  withLines: (a, kept) => ({ ...a, lines: keptLines(kept) }),
  run: inBrowser("script.prepare"),
  summary: (a) => `Save the script "${short(a.title, 40)}" (${a.lines.length} ${a.lines.length === 1 ? "line" : "lines"}) to your scripts.`,
  preview: (a) => [a.title, "", ...a.lines.map((l, i) => `${i + 1}. ${l}`)].join("\n"),
};

export { PHONE };

const NUMBER_IN_TEXT = /\+?\d[\d\s().-]*\d/g;
/** Numbers anyone may dial in an emergency: public, not made up. */
const EMERGENCY = new Set(["911", "112", "999"]);
const digitsOf = (s: string) => s.replace(/\D/g, "");

/**
 * True when the digits of a phone number are in something real: what the person typed or saved, their
 * notes (contacts included), or a document or another person's words they were warned about. Each
 * text is read alone, so two nearby numbers are never joined. A number with or without its country
 * code counts as the same one.
 */
export function phoneGrounded(to: string, ctx: ToolContext): boolean {
  const d = digitsOf(to);
  if (EMERGENCY.has(d)) return true;
  const texts = [...ctx.userTexts, ...(ctx.ownWords ?? []), ...ctx.notes.map((n) => n.text), ...ctx.untrustedTexts, ctx.partnerSaid];
  return texts.some((t) =>
    (t.match(NUMBER_IN_TEXT) ?? []).some((m) => {
      const s = digitsOf(m);
      return s === d || (Math.min(s.length, d.length) >= 7 && (s.endsWith(d) || d.endsWith(s)));
    }),
  );
}

/** Refuses a number the model made up. */
export function checkPhone(to: string | undefined, ctx: ToolContext): void {
  if (!to || !PHONE.test(to)) throw new ToolError("That needs a phone number. Ask the person for it.");
  if (!phoneGrounded(to, ctx)) throw new ToolError("That number is not one the person gave or saved. Ask the person for the number.");
}
const EMAIL = /^[^\s@?&#/:,;]+@[^\s@?&#/:,;]+\.[^\s@?&#/:,;]+$/;

/** The link the person's device opens. Only phone numbers and email addresses are let into it. */
function handoffHref(a: z.infer<typeof HandoffShareArgs>, ctx: ToolContext): string | undefined {
  const enc = encodeURIComponent;
  const need = (ok: boolean, what: string) => {
    if (!ok) throw new ToolError(`That needs ${what}. Ask the person for it.`);
  };
  switch (a.kind) {
    case "sms":
      checkPhone(a.to, ctx);
      return `sms:${a.to!.replace(/[^\d+]/g, "")}?body=${enc(a.text)}`;
    case "call":
      checkPhone(a.to, ctx);
      return `tel:${a.to!.replace(/[^\d+]/g, "")}`;
    case "email":
      need(!!a.to && EMAIL.test(a.to), "an email address");
      return `mailto:${a.to}?subject=${enc(a.title)}&body=${enc(a.text)}`;
    default:
      return undefined;
  }
}

const handoffShare: ToolDef<z.infer<typeof HandoffShareArgs>, Handoff> = {
  name: "handoff.share",
  description:
    "Hand text to the person's own phone to share, text, email, call or print. Nothing is sent: their app opens and they press send. Always waits for their approval.",
  tier: "external",
  where: "server",
  args: HandoffShareArgs,
  // The words leave the device: each sentence is tagged on the card, and only ticked ones go. A title they didn't give is "Message".
  normalize: (a, ctx) => ({ ...a, title: plainTitle(a.title, "Message", ctx), text: ownFirst(a.text, ctx).text }),
  async precheck(args, ctx) {
    handoffHref(args, ctx);
  },
  lines: (a, ctx) => draftLines(a.text, sentences, ctx?.userTexts ?? []),
  notice: (a, ctx) => draftNotice(a.text, ctx),
  withLines: draftWith,
  preview(a) {
    const to = { sms: "Text message to", email: "Email to", call: "Call", share: "", print: "" }[a.kind];
    const lines = [`Title: ${a.title}`, "", a.text];
    return (to && a.to ? [`${to} ${a.to}`, ...lines] : lines).join("\n");
  },
  async run(args, ctx) {
    const href = handoffHref(args, ctx);
    return href ? { kind: args.kind, href, title: args.title, text: args.text } : { kind: args.kind, title: args.title, text: args.text };
  },
  summary(a) {
    switch (a.kind) {
      case "sms":
        return `Open a text to ${a.to}: "${short(a.text)}" You press send.`;
      case "email":
        return `Open an email to ${a.to} about "${short(a.title, 40)}". You press send.`;
      case "call":
        return `Call ${a.to} from your phone.`;
      case "print":
        return `Print "${short(a.title, 40)}".`;
      default:
        return `Share "${short(a.title, 40)}" from your device. You choose where it goes.`;
    }
  },
};

const CORE = [notesSearch, notesPropose, phraseSave, skillLoad, messageDraft, scriptPrepare, handoffShare];

/** Registers the core tools. Safe to call more than once. */
export function registerCoreTools(): void {
  for (const t of CORE) registerTool(t);
}

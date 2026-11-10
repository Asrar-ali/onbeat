import { z } from "zod";
import type { Handoff, ToolContext, ToolDef } from "@/harness/agent/types";
import { meaningGuard } from "@/harness/keywords/meaning-guard";
import { extractClaims, claimSupported } from "@/lib/suggest/validate";
import { dayInWords, parseLocal, whenInWords } from "@/lib/local-time";
import { normalize, tokenize } from "@/lib/text";
import type { ReviewLine } from "@/harness/policy/lines";
import { groundLine } from "@/harness/policy/grounding";
import { dateStated } from "./date-stated";
import { checkPhone, checkWords, groundSources, keptLines, plainTitle, reviewLines, short, ToolError } from "./core";
import { registerTool } from "./registry";

/**
 * Tools for visits and calls: a prep sheet before, a summary after, a calendar reminder, and a call
 * with the lines to say. Nothing here sends anything: the external ones return a Handoff that the
 * person's own app opens, after the person says yes.
 */

// ---------- visit.prepare ----------

const Line = z.string().trim().min(1).max(200);

const VisitPrepareArgs = z.object({
  questions: z.array(Line).max(8),
  /** Medications to bring up. Only those the notes name are kept. */
  medications: z.array(z.string().trim().min(1).max(80)).max(12),
  /** What is new or different since the last visit, in the person's words. */
  changes: z.array(Line).max(8),
});

export interface PrepSheet {
  /** The person's own questions and changes: on the sheet. */
  questions: string[];
  medications: string[];
  changes: string[];
  /** Medications the model listed that the notes do not name. They were left off the sheet. Present only when there are some. */
  notInNotes?: string[];
  /**
   * Questions and changes that are not the person's own words (OnBeat's, or from their notes). They are
   * not on the sheet; the person can tick one to add it. Present only when there are some.
   */
  offered?: OfferedLine[];
}

export type OfferedLine = ReviewLine & { part: "questions" | "changes" | "medications" };

/**
 * A note that is about an allergy, something stopped or in the past, or someone else's medicine. A
 * medicine named only in such a note is never offered: it would read as one the person takes now.
 */
const NOT_NOW = /\b(?:allerg\w*|stop(?:s|ped|ping)?|no longer|was on|previous(?:ly)?|used to|mum|mom|mother|dad|father|wife|husband|son|daughter|brother|sister|partner)\b/i;

/** "10mg" and "10 mg" are the same dose: put a space between a number and what follows it. */
const spaced = (s: string) => normalize(s).replace(/(\d)(\p{L})/gu, "$1 $2");

/**
 * True when the entry, word for word and in that order, is a run of words in one note, and it names
 * something (a word of at least three letters). "baclofen 10mg" matches a note saying "baclofen 10 mg";
 * "baclofen 20 mg", "10 mg baclofen" (not in that order), "warfarin" and a bare "10" do not.
 */
function namedInNotes(entry: string, notes: { text: string }[]): boolean {
  const words = tokenize(spaced(entry));
  if (!words.some((w) => /^\p{L}{3,}/u.test(w))) return false;
  return notes.some((n) => {
    const have = tokenize(spaced(n.text));
    for (let i = 0; i + words.length <= have.length; i++) if (words.every((w, j) => have[i + j] === w)) return true;
    return false;
  });
}

const visitPrepare: ToolDef<z.infer<typeof VisitPrepareArgs>, PrepSheet> = {
  name: "visit.prepare",
  description:
    "Make the sheet for a visit: the person's questions, their medications (only ones their notes name; others are dropped) and what has changed since last time, in the person's own words. A question or change with words they did not give is left off the sheet and offered to them, unticked.",
  tier: "draft",
  where: "server",
  args: VisitPrepareArgs,
  async run(args, ctx) {
    // Questions and changes are words the person hands over: only their own go on the sheet. The rest are offered, unticked.
    const [questions, changes] = await Promise.all([reviewLines(args.questions, ctx), reviewLines(args.changes, ctx)]);
    const own = (lines: ReviewLine[]) => lines.filter((l) => l.source === "you").map((l) => l.text);
    const offered: OfferedLine[] = [
      ...questions.filter((l) => l.source !== "you").map((l) => ({ ...l, part: "questions" as const })),
      ...changes.filter((l) => l.source !== "you").map((l) => ({ ...l, part: "changes" as const })),
    ];
    // A medicine is never put on the sheet by OnBeat: one a current note of theirs names is offered, unticked.
    const current = ctx.notes.filter((n) => !NOT_NOW.test(n.text));
    const dropped: string[] = [];
    for (const m of args.medications) {
      if (namedInNotes(m, current)) offered.push({ text: m, source: "notes", part: "medications" });
      else if (!namedInNotes(m, ctx.notes)) dropped.push(m);
    }
    return { questions: own(questions), medications: [], changes: own(changes), ...(dropped.length ? { notInNotes: dropped } : {}), ...(offered.length ? { offered } : {}) };
  },
};

// ---------- visit.summarize ----------

const VisitSummarizeArgs = z.object({
  /** Who the visit was with, as the person said it. */
  who: z.string().trim().min(1).max(60).optional(),
  /** Short lines in the person's own words. */
  lines: z.array(Line).min(1).max(8),
});

export type SummaryCheck = { ok: true } | { ok: false; reason: "detail" | "negation" | "direction" | "unsaid"; detail: string };

/**
 * Words that say which way something went or how often. They are not names or numbers, so the claim
 * checks let them pass, yet "easier" for "harder" turns what was said around.
 */
const DIRECTION = new Set([
  "easier", "harder", "better", "worse", "more", "less", "faster", "slower", "stronger", "weaker", "higher", "lower", "bigger", "smaller",
  "improved", "worsened", "increased", "decreased", "gone", "always", "often", "sometimes", "only", "all", "every", "everything", "much", "worst", "best",
]);

const contentWords = (s: string) => tokenize(s).filter((w) => w.length >= 3);

/** The user line a summary line is most likely about: the one it shares most words with. Undefined when it shares none. */
function closestLine(line: string, userLines: string[]): string | undefined {
  const mine = new Set(contentWords(line));
  let best: { text: string; shared: number } | undefined;
  for (const text of userLines) {
    const shared = contentWords(text).filter((w) => mine.has(w)).length;
    if (shared > (best?.shared ?? 0)) best = { text, shared };
  }
  return best?.text;
}

/**
 * One line of a summary against what the person said. It must be about something they said (it shares
 * words with one of their lines). It may not add a name, number, health term or date they did not say
 * (meaningGuard, the same claim checks the replies use). It may say no or not only if that same line of
 * theirs does, and it may use a word like "easier", "worse" or "always" only if that line does: a
 * check across all their lines at once would let a no or an "easier" said about something else turn it around.
 */
export function guardSummaryLine(line: string, userLines: string[]): SummaryCheck {
  const closest = closestLine(line, userLines);
  if (!closest) return { ok: false, reason: "unsaid", detail: "something the person did not say" };
  // Names, numbers, health terms and dates may come from any of their lines; negation is judged against the closest one below.
  const all = meaningGuard(line, userLines, []);
  if (!all.ok && all.reason !== "negation") {
    const claim = extractClaims(line).find((c) => !claimSupported(c, userLines.join("\n")));
    return { ok: false, reason: "detail", detail: claim ?? all.reason ?? "a detail" };
  }
  const near = meaningGuard(line, [closest], []);
  if (!near.ok && near.reason === "negation") return { ok: false, reason: "negation", detail: "no or not" };
  const said = new Set(tokenize(closest));
  const turned = tokenize(line).find((w) => DIRECTION.has(w) && !said.has(w));
  if (turned) return { ok: false, reason: "direction", detail: turned };
  return { ok: true };
}

const refusal = (what: string, c: Exclude<SummaryCheck, { ok: true }>) =>
  `${what} says "${c.detail}", which the person did not say. Ask them, or leave it out.`;

const visitSummarize: ToolDef<z.infer<typeof VisitSummarizeArgs>, { title: string; lines: string[]; summary: string }> = {
  name: "visit.summarize",
  description:
    "After a visit, write a short summary in the person's own words, as first-person lines. Every name, number, day, medication and health word must be one the person said; others are refused. Offer to keep it as a note.",
  tier: "draft",
  where: "server",
  args: VisitSummarizeArgs,
  async run(args, ctx) {
    // Only what the person typed or said. The other person's words are not theirs, and neither are notes.
    if (!ctx.userTexts.some((t) => t.trim())) throw new ToolError("The person hasn't said anything about the visit yet. Ask them first.");
    if (args.who) {
      const c = guardSummaryLine(args.who, ctx.userTexts);
      if (!c.ok) throw new ToolError(refusal("The name of who the visit was with", c));
    }
    for (const [i, line] of args.lines.entries()) {
      const c = guardSummaryLine(line, ctx.userTexts);
      if (!c.ok) throw new ToolError(refusal(`Line ${i + 1}`, c));
    }
    return { title: args.who ? `My visit with ${args.who}` : "My visit", lines: args.lines, summary: args.lines.join(" ") };
  },
};

// ---------- reminder.ics ----------

const ReminderIcsArgs = z.object({
  title: z.string().trim().min(1).max(80),
  /** Local date and time on the person's clock, "2026-11-03T14:30". No time zone: the calendar app uses the device's. */
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
  minutes: z.number().int().min(5).max(24 * 60).default(60),
  location: z.string().trim().min(1).max(120).optional(),
  notes: z.string().trim().min(1).max(300).optional(),
  /** How long before the start the calendar rings; 0 for no alarm. */
  remindMinutes: z.number().int().min(0).max(2880).default(60),
});

const pad = (n: number, len = 2) => String(n).padStart(len, "0");

/** A date and time with no time zone attached. */
function parseStart(start: string): Date {
  const date = parseLocal(start);
  if (!date) throw new ToolError("That date and time is not real. Ask the person when it is.");
  return date;
}

const icsLocal = (d: Date) =>
  `${pad(d.getUTCFullYear(), 4)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00`;

const DAY_MS = 24 * 60 * 60_000;

/** Says whether a start is plausible: not already past and not more than a year off, on the person's own clock. */
function checkAhead(start: Date, ctx: ToolContext): void {
  // Without the person's own clock (an older browser) the server's is used, which can be a day off.
  const now = ctx.localNow ? parseStart(ctx.localNow) : new Date();
  const slack = ctx.localNow ? 0 : DAY_MS;
  if (start.getTime() < now.getTime() - slack) {
    throw new ToolError(`That time has already passed (today is ${dayInWords(now)}). Ask the person which day and time the appointment is. Do not guess.`);
  }
  if (start.getTime() > now.getTime() + 366 * DAY_MS + slack) {
    throw new ToolError(`That is more than a year away (today is ${dayInWords(now)}). Ask the person which day and time the appointment is. Do not guess.`);
  }
}

const escapeText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Lines longer than 75 bytes are folded: a CRLF and a space, never in the middle of a character. */
function fold(line: string): string[] {
  const encoder = new TextEncoder();
  const out: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    // A continuation line starts with a space, which counts toward its 75.
    if (bytes + size > 75) {
      out.push(current);
      current = " ";
      bytes = 1;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out;
}

function buildIcs(a: z.infer<typeof ReminderIcsArgs>, now: Date): string {
  const start = parseStart(a.start);
  const end = new Date(start.getTime() + a.minutes * 60_000);
  const stamp = `${icsLocal(now)}Z`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//OnBeat//Reminder//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${crypto.randomUUID()}@onbeat`,
    // The one time that is in UTC, as the format requires. The event itself is on the person's own clock.
    `DTSTAMP:${stamp}`,
    `DTSTART:${icsLocal(start)}`,
    `DTEND:${icsLocal(end)}`,
    `SUMMARY:${escapeText(a.title)}`,
    ...(a.location ? [`LOCATION:${escapeText(a.location)}`] : []),
    ...(a.notes ? [`DESCRIPTION:${escapeText(a.notes)}`] : []),
    ...(a.remindMinutes > 0 ? ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escapeText(a.title)}`, `TRIGGER:-PT${a.remindMinutes}M`, "END:VALARM"] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.flatMap(fold).join("\r\n") + "\r\n";
}

const reminderIcs: ToolDef<z.infer<typeof ReminderIcsArgs>, Handoff> = {
  name: "reminder.ics",
  description:
    "Make a calendar reminder for an appointment as an .ics file the person's own calendar opens. Nothing is added until they approve and open it. Ask for the date and time; never guess them.",
  tier: "external",
  where: "server",
  args: ReminderIcsArgs,
  // A title the person didn't give is "Appointment"; a note or place they didn't type as a whole turn is left off.
  normalize(a, ctx) {
    const theirs = (text?: string) => !!text && groundLine(text, groundSources(ctx)).source === "you";
    return { ...a, title: plainTitle(a.title, "Appointment", ctx), location: theirs(a.location) ? a.location : undefined, notes: theirs(a.notes) ? a.notes : undefined };
  },
  async precheck(args, ctx) {
    checkAhead(parseStart(args.start), ctx);
    // The day is the person's to give: it must be written in what they typed, or in a document or words they were warned about.
    if (!dateStated(args.start, [...ctx.userTexts, ...(ctx.ownWords ?? []), ...ctx.untrustedTexts, ctx.partnerSaid], ctx.localNow)) {
      throw new ToolError(`The person has not said which day this is, and it is not in the document. Ask the person which day the appointment is (today is ${dayInWords(ctx.localNow ? parseStart(ctx.localNow) : new Date())}). Do not guess.`);
    }
  },
  preview(a) {
    const start = parseStart(a.start);
    // The date in words comes first: it is what the person must check.
    return [whenInWords(start), `Calendar event: ${a.title}`, `Length: ${a.minutes} minutes`, ...(a.location ? [`Where: ${a.location}`] : []), ...(a.notes ? [`Note: ${a.notes}`] : []), a.remindMinutes ? `Reminder: ${a.remindMinutes} minutes before` : "No reminder"].join("\n");
  },
  summary: (a) => `Make a calendar reminder for "${short(a.title, 40)}" on ${whenInWords(parseStart(a.start))}. You open it in your calendar.`,
  async run(args) {
    const ics = buildIcs(args, new Date());
    // No link: the browser saves `text` as a file (see openHandoff). A data: address must never be navigated to.
    return { kind: "ics", title: args.title, text: ics };
  },
};

// ---------- handoff.call ----------

const HandoffCallArgs = z.object({
  to: z.string().trim().min(2).max(40),
  title: z.string().trim().min(1).max(80),
  /** Short lines to say on the call, in order. */
  script: z.array(Line).min(1).max(8),
});

const numbered = (lines: string[]) => lines.map((l, i) => `${i + 1}. ${l}`).join("\n");

const handoffCall: ToolDef<z.infer<typeof HandoffCallArgs>, Handoff> = {
  name: "handoff.call",
  description:
    "Get a phone call ready: opens the person's dialler with the number and gives them the lines to say, one by one. Nothing is dialled until they approve and press call.",
  tier: "external",
  where: "server",
  args: HandoffCallArgs,
  // The lines are tagged on the card and only ticked ones are kept; a title the person didn't give is "Phone call".
  normalize: (a, ctx) => ({ ...a, title: plainTitle(a.title, "Phone call", ctx) }),
  async precheck(args, ctx) {
    checkPhone(args.to, ctx);
    checkWords(args.script, ctx.maxReplyWords);
  },
  lines: (a) => a.script,
  withLines: (a, kept) => ({ ...a, script: keptLines(kept) }),
  preview: (a) => [`Call ${a.to}`, `Title: ${a.title}`, "", "What you can say:", numbered(a.script)].join("\n"),
  summary: (a) => `Call ${a.to} from your phone. Your lines are ready.`,
  async run(args, ctx) {
    checkPhone(args.to, ctx);
    return { kind: "call", href: `tel:${args.to.replace(/[^\d+]/g, "")}`, title: args.title, text: numbered(args.script) };
  },
};

const APPOINTMENTS = [visitPrepare, visitSummarize, reminderIcs, handoffCall];

/** Registers the appointment tools. Safe to call more than once. */
export function registerAppointmentTools(): void {
  for (const t of APPOINTMENTS) registerTool(t);
}

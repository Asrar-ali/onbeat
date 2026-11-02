import { z } from "zod";
import type { Handoff, ToolDef } from "@/harness/agent/types";
import { extractClaims, claimSupported } from "@/lib/suggest/validate";
import { normalize, tokenize } from "@/lib/text";
import { checkDraft, PHONE, short, ToolError } from "./core";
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
  questions: string[];
  medications: string[];
  changes: string[];
  /** Medications the model listed that the notes do not name. They were left off the sheet. Present only when there are some. */
  notInNotes?: string[];
}

/** "10mg" and "10 mg" are the same dose: put a space between a number and what follows it. */
const spaced = (s: string) => normalize(s).replace(/(\d)(\p{L})/gu, "$1 $2");

/**
 * True when every word and number of the entry is in the notes and it names something (a word of
 * at least three letters), so "baclofen 10mg" matches a note saying "baclofen 10 mg", while
 * "baclofen 20 mg", "warfarin" and a bare "10" do not.
 */
function namedInNotes(entry: string, notes: { text: string }[]): boolean {
  const have = new Set(tokenize(spaced(notes.map((n) => n.text).join("\n"))));
  const words = tokenize(spaced(entry));
  return words.some((w) => /^\p{L}{3,}/u.test(w)) && words.every((w) => have.has(w));
}

const visitPrepare: ToolDef<z.infer<typeof VisitPrepareArgs>, PrepSheet> = {
  name: "visit.prepare",
  description:
    "Make the sheet for a visit: the person's questions, their medications (only ones their notes name; others are dropped) and what has changed since last time. Words the person will say or hand over are checked like a reply.",
  tier: "draft",
  where: "server",
  args: VisitPrepareArgs,
  async run(args, ctx) {
    // Questions and changes are words the person hands over, so they get the reply checks (and, in a health pack, the second check).
    await Promise.all([
      ...args.questions.map((q, i) => checkDraft(q, ctx, undefined, `Question ${i + 1}`)),
      ...args.changes.map((c, i) => checkDraft(c, ctx, undefined, `Change ${i + 1}`)),
    ]);
    const kept: string[] = [];
    const dropped: string[] = [];
    for (const m of args.medications) (namedInNotes(m, ctx.notes) ? kept : dropped).push(m);
    return { questions: args.questions, medications: kept, changes: args.changes, ...(dropped.length ? { notInNotes: dropped } : {}) };
  },
};

// ---------- visit.summarize ----------

const VisitSummarizeArgs = z.object({
  /** Who the visit was with, as the person said it. */
  who: z.string().trim().min(1).max(60).optional(),
  /** Short lines in the person's own words. */
  lines: z.array(Line).min(1).max(8),
});

export type SummaryCheck = { ok: true } | { ok: false; reason: "detail" | "negation"; detail: string };

const NEGATION = /\b(?:not|no|never|none|nothing|nobody|without|cannot)\b|n't\b/;

/**
 * One line of a summary against what the person said. Every name, number, day, dose, medication and
 * health term in it must be in their lines, and it may not say no or not unless they did. The same
 * claim checks the replies use (extractClaims, claimSupported).
 */
export function guardSummaryLine(line: string, userLines: string[]): SummaryCheck {
  const said = userLines.join("\n");
  for (const claim of extractClaims(line)) {
    if (!claimSupported(claim, said)) return { ok: false, reason: "detail", detail: claim };
  }
  if (NEGATION.test(normalize(line)) && !NEGATION.test(normalize(said))) return { ok: false, reason: "negation", detail: "no or not" };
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

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n: number, len = 2) => String(n).padStart(len, "0");

/** A date and time with no time zone attached: dates are worked out in UTC only so that the clock and calendar do not shift. */
function parseLocal(start: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(start);
  const bad = () => new ToolError("That date and time is not real. Ask the person when it is.");
  if (!m) throw bad();
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d || date.getUTCHours() !== h || date.getUTCMinutes() !== mi) throw bad();
  return date;
}

const icsLocal = (d: Date) =>
  `${pad(d.getUTCFullYear(), 4)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00`;

/** "Tuesday, 3 November 2026 at 2:30 pm". */
function whenInWords(d: Date): string {
  const h = d.getUTCHours();
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} at ${h % 12 || 12}:${pad(d.getUTCMinutes())} ${h < 12 ? "am" : "pm"}`;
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
  const start = parseLocal(a.start);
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
  async precheck(args, ctx) {
    parseLocal(args.start);
    await checkDraft(args.title.toLowerCase(), ctx, undefined, "The title");
    if (args.location) await checkDraft(args.location, ctx, undefined, "The place");
    if (args.notes) await checkDraft(args.notes, ctx, undefined, "The note");
  },
  preview(a) {
    const start = parseLocal(a.start);
    return [`Calendar event: ${a.title}`, `When: ${whenInWords(start)}`, `Length: ${a.minutes} minutes`, ...(a.location ? [`Where: ${a.location}`] : []), ...(a.notes ? [`Note: ${a.notes}`] : []), a.remindMinutes ? `Reminder: ${a.remindMinutes} minutes before` : "No reminder"].join("\n");
  },
  summary: (a) => `Make a calendar reminder for "${short(a.title, 40)}" on ${whenInWords(parseLocal(a.start))}. You open it in your calendar.`,
  async run(args) {
    const ics = buildIcs(args, new Date());
    return { kind: "ics", href: `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`, title: args.title, text: ics };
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
  async precheck(args, ctx) {
    if (!PHONE.test(args.to)) throw new ToolError("That needs a phone number. Ask the person for it.");
    await checkDraft(args.title.toLowerCase(), ctx, undefined, "The title");
    for (const [i, line] of args.script.entries()) await checkDraft(line, ctx, ctx.maxReplyWords, `Line ${i + 1}`);
  },
  preview: (a) => [`Call ${a.to}`, `Title: ${a.title}`, "", "What you can say:", numbered(a.script)].join("\n"),
  summary: (a) => `Call ${a.to} from your phone. Your lines are ready.`,
  async run(args) {
    if (!PHONE.test(args.to)) throw new ToolError("That needs a phone number. Ask the person for it.");
    return { kind: "call", href: `tel:${args.to.replace(/[^\d+]/g, "")}`, title: args.title, text: numbered(args.script) };
  },
};

const APPOINTMENTS = [visitPrepare, visitSummarize, reminderIcs, handoffCall];

/** Registers the appointment tools. Safe to call more than once. */
export function registerAppointmentTools(): void {
  for (const t of APPOINTMENTS) registerTool(t);
}

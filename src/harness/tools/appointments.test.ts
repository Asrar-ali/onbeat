// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { ToolContext } from "@/harness/agent/types";
import { guardSummaryLine, registerAppointmentTools } from "./appointments";
import { ToolError } from "./core";
import { getTool } from "./registry";

registerAppointmentTools();

const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  sessionId: "s",
  notes: [
    { id: "n1", kind: "about-me", text: "I take baclofen 10 mg for stiffness in my right leg." },
    { id: "n2", kind: "routine", text: "Physio with Priya on Tuesdays." },
  ],
  userTexts: ["I told Dr. Patel that swallowing is harder at dinner.", "She wants to see me again in two weeks."],
  untrustedTexts: [],
  partnerSaid: "",
  pack: "doctor",
  maxReplyWords: 12,
  ...over,
});

const run = async (name: string, args: unknown, c = ctx()) => {
  const t = getTool(name)!;
  return t.run(t.args.parse(args), c);
};

describe("appointment tools", () => {
  it("registers the four tools with their tier and where they run", () => {
    registerAppointmentTools();
    expect(["visit.prepare", "visit.summarize", "reminder.ics", "handoff.call"].map((n) => [n, getTool(n)!.tier, getTool(n)!.where])).toEqual([
      ["visit.prepare", "draft", "server"],
      ["visit.summarize", "draft", "server"],
      ["reminder.ics", "external", "server"],
      ["handoff.call", "external", "server"],
    ]);
  });
});

describe("visit.prepare", () => {
  it("lists questions, medications from the notes, and what changed", async () => {
    const sheet = await run("visit.prepare", {
      questions: ["Can I walk further?", "Is swallowing harder at dinner normal?"],
      medications: ["baclofen 10 mg"],
      changes: ["Swallowing is harder at dinner."],
    });
    expect(sheet).toEqual({
      questions: ["Can I walk further?", "Is swallowing harder at dinner normal?"],
      medications: ["baclofen 10 mg"],
      changes: ["Swallowing is harder at dinner."],
    });
  });

  it("drops a medication the model invents, and says which", async () => {
    const sheet = (await run("visit.prepare", {
      questions: ["Can I walk further?"],
      medications: ["baclofen 10 mg", "warfarin 5 mg", "Tylenol"],
      changes: [],
    })) as { medications: string[]; notInNotes?: string[] };
    expect(sheet.medications).toEqual(["baclofen 10 mg"]);
    expect(sheet.notInNotes).toEqual(["warfarin 5 mg", "Tylenol"]);
  });

  it("drops a known medication with a dose the notes do not give", async () => {
    const sheet = (await run("visit.prepare", { questions: [], medications: ["baclofen 20 mg", "Baclofen 10mg", "baclofen"], changes: [] })) as { medications: string[] };
    expect(sheet.medications).toEqual(["Baclofen 10mg", "baclofen"]);
  });

  it("drops filler that only looks like a medication, and numbers alone", async () => {
    const sheet = (await run("visit.prepare", { questions: [], medications: ["10", "some pills", "my vitamins"], changes: [] })) as { medications: string[] };
    expect(sheet.medications).toEqual([]);
  });

  it("leaves notInNotes out when nothing was dropped", async () => {
    expect(await run("visit.prepare", { questions: [], medications: ["baclofen"], changes: [] })).not.toHaveProperty("notInNotes");
  });

  it("refuses a question or a change that adds a health fact nothing backs", async () => {
    await expect(run("visit.prepare", { questions: ["Is my ankle swelling normal?"], medications: [], changes: [] })).rejects.toBeInstanceOf(ToolError);
    await expect(run("visit.prepare", { questions: [], medications: [], changes: ["I fell on Monday."] })).rejects.toBeInstanceOf(ToolError);
  });

  it("asks the health check in a health pack, and refuses what it calls invented", async () => {
    const checkHealth = vi.fn(async (d: string) => (d.includes("dizzy") ? ("invented" as const) : ("ok" as const)));
    await expect(run("visit.prepare", { questions: [], medications: [], changes: ["I get dizzy."] }, ctx({ checkHealth, userTexts: ["I get dizzy"] }))).rejects.toBeInstanceOf(ToolError);
    expect(checkHealth).toHaveBeenCalled();
    const front = vi.fn(async () => "invented" as const);
    await run("visit.prepare", { questions: ["Can I park nearby?"], medications: [], changes: [] }, ctx({ pack: "front-desk", checkHealth: front }));
    expect(front).not.toHaveBeenCalled();
  });

  it("has an empty sheet when given nothing, and caps what it takes", async () => {
    expect(await run("visit.prepare", { questions: [], medications: [], changes: [] })).toEqual({ questions: [], medications: [], changes: [] });
    expect(() => getTool("visit.prepare")!.args.parse({ questions: Array(9).fill("Why?"), medications: [], changes: [] })).toThrow();
  });
});

describe("visit.summarize", () => {
  it("keeps lines in the person's own words", async () => {
    const out = await run("visit.summarize", { who: "Dr. Patel", lines: ["I told Dr. Patel that swallowing is harder at dinner.", "She wants to see me again in two weeks."] });
    expect(out).toEqual({
      title: "My visit with Dr. Patel",
      lines: ["I told Dr. Patel that swallowing is harder at dinner.", "She wants to see me again in two weeks."],
      summary: "I told Dr. Patel that swallowing is harder at dinner. She wants to see me again in two weeks.",
    });
  });

  it("passes the claim check against the session's user lines, line by line", () => {
    const user = ["I told Dr. Patel that swallowing is harder at dinner.", "She wants to see me again in two weeks."];
    expect(guardSummaryLine("Swallowing is harder at dinner.", user)).toEqual({ ok: true });
    expect(guardSummaryLine("Told Dr. Patel swallowing is harder at dinner.", user)).toEqual({ ok: true });
    expect(guardSummaryLine("See Dr. Patel again in two weeks.", user)).toEqual({ ok: true });
  });

  it("rejects a name, number, day, medication or health term the person never said", () => {
    const user = ["I told Dr. Patel that swallowing is harder at dinner."];
    expect(guardSummaryLine("Dr. Lee changed my baclofen.", user)).toMatchObject({ ok: false, reason: "detail" });
    expect(guardSummaryLine("Come back in three weeks.", user)).toMatchObject({ ok: false, reason: "detail" });
    expect(guardSummaryLine("Come back on Friday.", user)).toMatchObject({ ok: false, reason: "detail" });
    expect(guardSummaryLine("My ankle hurts.", user)).toMatchObject({ ok: false, reason: "detail" });
  });

  it("rejects a line that says no or not when the person never did", () => {
    const user = ["I told Dr. Patel that swallowing is harder at dinner."];
    expect(guardSummaryLine("Swallowing is not harder at dinner.", user)).toMatchObject({ ok: false, reason: "negation" });
    expect(guardSummaryLine("I never told Dr. Patel.", user)).toMatchObject({ ok: false, reason: "negation" });
    expect(guardSummaryLine("It is not harder.", ["It is not harder."])).toEqual({ ok: true });
  });

  it("refuses a summary with an invented detail, and says which line", async () => {
    await expect(run("visit.summarize", { lines: ["I told Dr. Patel that swallowing is harder at dinner.", "Dr. Lee wants an X-ray."] })).rejects.toThrow(/Line 2/);
    await expect(run("visit.summarize", { who: "Dr. Lee", lines: ["I told Dr. Patel."] })).rejects.toBeInstanceOf(ToolError);
  });

  it("refuses anything when the person has said nothing yet", async () => {
    await expect(run("visit.summarize", { lines: ["I felt fine."] }, ctx({ userTexts: [] }))).rejects.toBeInstanceOf(ToolError);
  });

  it("does not take the other person's words as the person's", async () => {
    const c = ctx({ userTexts: ["How was the visit?"], untrustedTexts: ["Take 50 mg of lisinopril."], partnerSaid: "Take 50 mg of lisinopril." });
    await expect(run("visit.summarize", { lines: ["Take 50 mg of lisinopril."] }, c)).rejects.toBeInstanceOf(ToolError);
  });
});

describe("reminder.ics", () => {
  const args = { title: "Physio", start: "2026-11-03T14:30", minutes: 45, location: "The clinic", notes: "Bring my notes.", remindMinutes: 30 };

  it("hands off an .ics with the start in local time and nothing sent", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const out = (await run("reminder.ics", args)) as { kind: string; href: string; text: string; title: string };
    expect(out.kind).toBe("ics");
    expect(out.title).toBe("Physio");
    expect(out.text).toContain("BEGIN:VCALENDAR\r\n");
    expect(out.text).toContain("DTSTART:20261103T143000\r\n");
    expect(out.text).toContain("DTEND:20261103T151500\r\n");
    expect(out.text).not.toMatch(/DTSTART[^\r]*Z/);
    expect(out.text).not.toMatch(/DTSTART;TZID/);
    expect(out.text).toContain("SUMMARY:Physio\r\n");
    expect(out.text).toContain("LOCATION:The clinic\r\n");
    expect(out.text).toContain("TRIGGER:-PT30M\r\n");
    expect(out.text).toMatch(/DTSTAMP:\d{8}T\d{6}Z\r\n/);
    expect(out.text).toMatch(/UID:[0-9a-f-]{36}@onbeat\r\n/);
    expect(out.text.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(out.href.startsWith("data:text/calendar;charset=utf-8,")).toBe(true);
    expect(decodeURIComponent(out.href.slice("data:text/calendar;charset=utf-8,".length))).toBe(out.text);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("ends on the next day, month or year when the event runs past midnight", async () => {
    const out = (await run("reminder.ics", { title: "Late", start: "2026-12-31T23:30", minutes: 60 })) as { text: string };
    expect(out.text).toContain("DTSTART:20261231T233000\r\n");
    expect(out.text).toContain("DTEND:20270101T003000\r\n");
  });

  it("escapes commas, semicolons, backslashes and new lines, and folds long lines", async () => {
    const out = (await run("reminder.ics", { title: "Physio", start: "2026-11-03T14:30", notes: "Ask: a, b; c\\d\nsecond line " + "word ".repeat(30) })) as { text: string };
    expect(out.text).toContain("Ask: a\\, b\\; c\\\\d\\nsecond line");
    for (const line of out.text.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });

  it("refuses a start that is not a real date and time", async () => {
    const t = getTool("reminder.ics")!;
    for (const start of ["2026-02-30T10:00", "2026-11-03T25:00", "tomorrow", "2026-11-03", "2026-11-03T10:00:00Z"]) {
      const parsed = t.args.safeParse({ title: "Physio", start });
      if (parsed.success) await expect(t.precheck!(parsed.data, ctx())).rejects.toBeInstanceOf(ToolError);
      else expect(parsed.success).toBe(false);
    }
  });

  it("checks its words like words the person says", async () => {
    const t = getTool("reminder.ics")!;
    await expect(t.precheck!(t.args.parse({ title: "Physio", start: "2026-11-03T14:30", location: "12 Elm Street" }), ctx())).rejects.toBeInstanceOf(ToolError);
    await expect(t.precheck!(t.args.parse({ title: "Physio", start: "2026-11-03T14:30", notes: "Take warfarin." }), ctx())).rejects.toBeInstanceOf(ToolError);
    await expect(t.precheck!(t.args.parse({ title: "Physio", start: "2026-11-03T14:30", location: "The clinic" }), ctx())).resolves.toBeUndefined();
  });

  it("is external, and its card says when in plain words", () => {
    const t = getTool("reminder.ics")!;
    const a = t.args.parse(args);
    expect(t.summary!(a)).toMatch(/Physio/);
    expect(t.summary!(a)).toMatch(/Tuesday, 3 November 2026/);
    expect(t.summary!(a)).toMatch(/2:30 pm/);
    expect(t.preview!(a)).toContain("The clinic");
    expect(t.preview!(a)).toContain("45 minutes");
  });
});

describe("handoff.call", () => {
  const args = { to: "+1 (555) 010-0100", title: "Refill", script: ["Hi. I need a refill, please.", "I use this device to talk."] };

  it("hands off a tel: link with the call script, and sends nothing", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await run("handoff.call", args)).toEqual({
      kind: "call",
      href: "tel:+15550100100",
      title: "Refill",
      text: "1. Hi. I need a refill, please.\n2. I use this device to talk.",
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("refuses a number that is not one", async () => {
    await expect(run("handoff.call", { ...args, to: "javascript:alert(1)" })).rejects.toBeInstanceOf(ToolError);
    await expect(run("handoff.call", { ...args, to: "" })).rejects.toThrow();
  });

  it("checks each script line before the person is asked", async () => {
    const t = getTool("handoff.call")!;
    await expect(t.precheck!(t.args.parse({ ...args, script: ["It is for warfarin."] }), ctx())).rejects.toBeInstanceOf(ToolError);
    await expect(t.precheck!(t.args.parse({ ...args, script: ["One two three four five six seven eight nine ten eleven twelve thirteen."] }), ctx())).rejects.toBeInstanceOf(ToolError);
    await expect(t.precheck!(t.args.parse(args), ctx())).resolves.toBeUndefined();
  });

  it("is external, and its card shows the number and every line", () => {
    const t = getTool("handoff.call")!;
    const a = t.args.parse(args);
    expect(t.summary!(a)).toBe("Call +1 (555) 010-0100 from your phone. Your lines are ready.");
    expect(t.preview!(a)).toContain("Call +1 (555) 010-0100");
    expect(t.preview!(a)).toContain("2. I use this device to talk.");
  });
});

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
  userTexts: ["I told Dr. Patel that swallowing is harder at dinner.", "She wants to see me again in two weeks.", "The pharmacy is +1 (555) 010-0100.", "The physio is on 3 November."],
  untrustedTexts: [],
  partnerSaid: "",
  pack: "doctor",
  localNow: "2026-10-30T09:00",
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
  it("puts the person's own questions and changes on the sheet; a medication from the notes is offered, unticked", async () => {
    const asked = await run("visit.prepare", { questions: ["Is swallowing harder at dinner?"], medications: ["baclofen 10 mg"], changes: [] }, ctx({ userTexts: ["is swallowing harder at dinner?"] }));
    expect(asked).toEqual({ questions: ["Is swallowing harder at dinner?"], medications: [], changes: [], offered: [{ text: "baclofen 10 mg", source: "notes", part: "medications" }] });
  });

  it("leaves a question or change OnBeat wrote off the sheet, and offers it unticked with where it came from", async () => {
    const sheet = await run("visit.prepare", { questions: ["Can I walk further?"], medications: [], changes: ["Swallowing is harder at dinner.", "My arm pain is worse."] }, ctx({ userTexts: ["swallowing is harder at dinner"] }));
    expect(sheet).toEqual({
      questions: [],
      medications: [],
      changes: ["Swallowing is harder at dinner."],
      offered: [
        { text: "Can I walk further?", source: "added", part: "questions" },
        { text: "My arm pain is worse.", source: "added", detail: "pain", part: "changes" },
      ],
    });
  });

  it("drops a medication the model invents, and says which", async () => {
    const sheet = (await run("visit.prepare", {
      questions: ["Can I walk further?"],
      medications: ["baclofen 10 mg", "warfarin 5 mg", "Tylenol"],
      changes: [],
    })) as { medications: string[]; notInNotes?: string[]; offered: { text: string; part: string }[] };
    expect(sheet.medications).toEqual([]);
    expect(sheet.offered.filter((o) => o.part === "medications").map((o) => o.text)).toEqual(["baclofen 10 mg"]);
    expect(sheet.notInNotes).toEqual(["warfarin 5 mg", "Tylenol"]);
  });

  it("drops a known medication with a dose the notes do not give", async () => {
    const sheet = (await run("visit.prepare", { questions: [], medications: ["baclofen 20 mg", "Baclofen 10mg", "baclofen"], changes: [] })) as { offered: { text: string }[] };
    expect(sheet.offered.map((o) => o.text)).toEqual(["Baclofen 10mg", "baclofen"]);
  });

  it("offers a medication only as the notes word it: the same words in the same order", async () => {
    const sheet = (await run("visit.prepare", { questions: [], medications: ["10 mg baclofen", "baclofen for stiffness", "baclofen 10 mg"], changes: [] })) as { offered: { text: string }[]; notInNotes?: string[] };
    expect(sheet.offered.map((o) => o.text)).toEqual(["baclofen 10 mg"]);
    expect(sheet.notInNotes).toEqual(["10 mg baclofen", "baclofen for stiffness"]);
  });

  it("does not stitch a medication together from two different notes", async () => {
    const c = ctx({ notes: [{ id: "a", kind: "about-me", text: "I take baclofen." }, { id: "b", kind: "about-me", text: "10 mg is the dose I was told about." }] });
    const sheet = (await run("visit.prepare", { questions: [], medications: ["baclofen 10 mg"], changes: [] }, c)) as { offered?: unknown[] };
    expect(sheet.offered).toBeUndefined();
  });

  it("drops filler that only looks like a medication, and numbers alone", async () => {
    const sheet = (await run("visit.prepare", { questions: [], medications: ["10", "some pills", "my vitamins"], changes: [] })) as { offered?: unknown[] };
    expect(sheet.offered).toBeUndefined();
  });

  it("leaves notInNotes out when nothing was dropped", async () => {
    expect(await run("visit.prepare", { questions: [], medications: ["baclofen"], changes: [] })).not.toHaveProperty("notInNotes");
  });

  it.each([
    "I am allergic to penicillin and take baclofen 10 mg.",
    "I stopped taking baclofen 10 mg last year.",
    "I no longer take baclofen 10 mg.",
    "I was on baclofen 10 mg after my stroke.",
    "Previously I took baclofen 10 mg.",
    "I used to take baclofen 10 mg.",
    "My mum takes baclofen 10 mg.",
    "My husband gets baclofen 10 mg.",
    "I take baclofen 10 mg but my sister takes none.",
  ])("never offers a medication from a note about allergy, the past or someone else: %s", async (text) => {
    const c = ctx({ notes: [{ id: "x", kind: "about-me", text }] });
    const sheet = (await run("visit.prepare", { questions: [], medications: ["baclofen 10 mg"], changes: [] }, c)) as { medications: string[]; offered?: unknown[] };
    expect(sheet.medications).toEqual([]);
    expect(sheet.offered).toBeUndefined();
  });

  it("offers a medication from a safe note even when another note is risky", async () => {
    const c = ctx({ notes: [{ id: "x", kind: "about-me", text: "My mum takes baclofen 10 mg." }, { id: "y", kind: "about-me", text: "I take baclofen 10 mg every morning." }] });
    const sheet = (await run("visit.prepare", { questions: [], medications: ["baclofen 10 mg"], changes: [] }, c)) as { offered: { text: string }[] };
    expect(sheet.offered.map((o) => o.text)).toEqual(["baclofen 10 mg"]);
  });

  it("never puts a health fact nothing backs on the sheet", async () => {
    const a = (await run("visit.prepare", { questions: ["Is my ankle swelling normal?"], medications: [], changes: [] })) as { questions: string[]; offered: unknown[] };
    expect(a.questions).toEqual([]);
    expect(a.offered).toHaveLength(1);
    const b = (await run("visit.prepare", { questions: [], medications: [], changes: ["I fell on Monday."] })) as { changes: string[]; offered: { detail?: string }[] };
    expect(b.changes).toEqual([]);
    expect(b.offered[0].detail).toBeTruthy();
  });

  it("asks the health check in a health pack, and keeps what it calls invented off the sheet", async () => {
    const checkHealth = vi.fn(async (d: string) => (d.includes("dizzy") ? ("invented" as const) : ("ok" as const)));
    const sheet = (await run("visit.prepare", { questions: [], medications: [], changes: ["I get dizzy."] }, ctx({ checkHealth, userTexts: ["I get dizzy"] }))) as { changes: string[]; offered: unknown[] };
    expect(sheet.changes).toEqual([]);
    expect(sheet.offered).toEqual([{ text: "I get dizzy.", source: "added", detail: "a health detail", part: "changes" }]);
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
    const user = ["Dr. Patel and I talked about my medication. She changed it. I will come back and my arm is stiff."];
    expect(guardSummaryLine("Dr. Lee changed my medication.", user)).toMatchObject({ ok: false, reason: "detail", detail: "Lee" });
    expect(guardSummaryLine("Come back in three weeks.", user)).toMatchObject({ ok: false, reason: "detail" });
    expect(guardSummaryLine("Come back on Friday.", user)).toMatchObject({ ok: false, reason: "detail" });
    expect(guardSummaryLine("My ankle is stiff.", user)).toMatchObject({ ok: false, reason: "detail", detail: "ankle" });
  });

  it("turns nothing around: easier for harder, always for sometimes", () => {
    const user = ["Swallowing is harder at dinner.", "Sometimes my arm shakes."];
    expect(guardSummaryLine("Swallowing is easier at dinner.", user)).toMatchObject({ ok: false, reason: "direction", detail: "easier" });
    expect(guardSummaryLine("Swallowing is better at dinner.", user)).toMatchObject({ ok: false, reason: "direction" });
    expect(guardSummaryLine("My arm always shakes.", user)).toMatchObject({ ok: false, reason: "direction", detail: "always" });
    expect(guardSummaryLine("Swallowing is harder at dinner.", user)).toEqual({ ok: true });
    expect(guardSummaryLine("Sometimes my arm shakes.", user)).toEqual({ ok: true });
  });

  it("does not let a no said about one thing excuse a not about another", () => {
    const user = ["Swallowing is harder at dinner.", "I do not take it with food."];
    expect(guardSummaryLine("Swallowing is not harder at dinner.", user)).toMatchObject({ ok: false, reason: "negation" });
    expect(guardSummaryLine("I do not take it with food.", user)).toEqual({ ok: true });
  });

  it("refuses a line that is about nothing the person said", () => {
    expect(guardSummaryLine("I felt fine.", ["How was the visit?"])).toMatchObject({ ok: false, reason: "unsaid" });
  });

  it("takes names and numbers from any of their lines", () => {
    const user = ["I told Dr. Patel that swallowing is harder at dinner.", "She wants to see me again in two weeks."];
    expect(guardSummaryLine("Dr. Patel wants to see me in two weeks.", user)).toEqual({ ok: true });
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
    const out = (await run("reminder.ics", args)) as { kind: string; text: string; title: string };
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
    // No link to navigate to: the browser saves the text as a file.
    expect(out).not.toHaveProperty("href");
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

  it("refuses a start that is already past, and one more than a year away, and tells the model to ask", async () => {
    const t = getTool("reminder.ics")!;
    const c = ctx({ userTexts: ["29 October, 30 October, 30 October 2027, 2 November"] });
    const at = (start: string) => t.precheck!(t.args.parse({ title: "Physio", start }), c);
    await expect(at("2026-10-29T14:30")).rejects.toThrow(/already passed \(today is Friday, 30 October 2026\)\. Ask the person/);
    await expect(at("2026-10-30T08:59")).rejects.toBeInstanceOf(ToolError);
    await expect(at("2027-11-02T09:00")).rejects.toThrow(/more than a year away.*Ask the person/);
    // Today later on, and a year ahead less a day, are fine.
    await expect(at("2026-10-30T14:30")).resolves.toBeUndefined();
    await expect(at("2027-10-30T09:00")).resolves.toBeUndefined();
  });

  it("allows a day either way when the browser sent no clock, since the server's clock may be in another time zone", async () => {
    const t = getTool("reminder.ics")!;
    const day = (offset: number) => {
      const d = new Date(Date.now() + offset * 86_400_000);
      return `${d.toISOString().slice(0, 10)}T12:00`;
    };
    const c = ctx({ localNow: undefined, userTexts: [day(0), day(-5)] });
    await expect(t.precheck!(t.args.parse({ title: "Physio", start: day(0) }), c)).resolves.toBeUndefined();
    await expect(t.precheck!(t.args.parse({ title: "Physio", start: day(-5) }), c)).rejects.toBeInstanceOf(ToolError);
  });

  it("keeps a place, title and note only when the person typed them (round 5: a whole turn, or the start of one for a title)", async () => {
    const t = getTool("reminder.ics")!;
    const at = { start: "2026-11-03T14:30" };
    const c = ctx({ userTexts: ["physio tuesday, bring the shoes"] });
    expect(t.normalize!(t.args.parse({ ...at, title: "Physio", location: "12 Elm Street", notes: "Take warfarin." }), c)).toMatchObject({ title: "Physio", location: undefined, notes: undefined });
    // Part of a turn is not the whole turn.
    expect(t.normalize!(t.args.parse({ ...at, title: "Stroke rehab review", notes: "Bring the shoes." }), c)).toMatchObject({ title: "Appointment", notes: undefined });
    expect(t.normalize!(t.args.parse({ ...at, title: "Physio", location: "12 Elm Street" }), ctx({ userTexts: ["12 Elm Street"] }))).toMatchObject({ location: "12 Elm Street" });
    expect(t.normalize!(t.args.parse({ ...at, title: "Physio", notes: "Bring the shoes." }), ctx({ userTexts: ["bring the shoes"] }))).toMatchObject({ notes: "Bring the shoes." });
    await expect(t.precheck!(t.args.parse({ ...at, title: "Physio", location: "The clinic" }), ctx())).resolves.toBeUndefined();
  });

  it("asks for the date when nobody gave it: the person's words, or a document, must hold the day", async () => {
    const t = getTool("reminder.ics")!;
    const at = (start: string, c: ToolContext) => t.precheck!(t.args.parse({ title: "Physio", start }), c);
    const nobody = ctx({ userTexts: ["Make a reminder for my physio"] });
    await expect(at("2026-11-03T14:30", nobody)).rejects.toThrow(/has not said which day.*Ask the person which day/);
    await expect(at("2026-11-03T14:30", ctx({ userTexts: ["Physio is on 3 November"] }))).resolves.toBeUndefined();
    await expect(at("2026-11-03T14:30", ctx({ userTexts: ["It is on November 3rd"] }))).resolves.toBeUndefined();
    await expect(at("2026-11-03T14:30", ctx({ userTexts: ["2026-11-03"] }))).resolves.toBeUndefined();
    await expect(at("2026-11-03T14:30", ctx({ userTexts: ["on 3/11"] }))).resolves.toBeUndefined();
    // Another day than the one named is not the day named.
    await expect(at("2026-11-04T14:30", ctx({ userTexts: ["Physio is on 3 November"] }))).rejects.toBeInstanceOf(ToolError);
    // A document the person was warned about holds the day.
    await expect(at("2026-11-03T14:30", ctx({ userTexts: ["Read this"], untrustedTexts: ["Your visit is on Tuesday, November 3, 2026 at 2:30 pm."] }))).resolves.toBeUndefined();
    // A weekday or "tomorrow" is enough only for a day close to the person's own today (Friday 30 October).
    await expect(at("2026-11-03T14:30", ctx({ userTexts: ["it is on Tuesday"] }))).resolves.toBeUndefined();
    await expect(at("2026-10-31T14:30", ctx({ userTexts: ["it is tomorrow"] }))).resolves.toBeUndefined();
    await expect(at("2026-11-10T14:30", ctx({ userTexts: ["it is on Tuesday"] }))).resolves.toBeUndefined();
    await expect(at("2026-12-01T14:30", ctx({ userTexts: ["it is on Tuesday"] }))).rejects.toBeInstanceOf(ToolError);
    await expect(at("2026-11-03T14:30", ctx({ userTexts: ["it is tomorrow"] }))).rejects.toBeInstanceOf(ToolError);
  });

  it("is external, and its card says when in plain words", () => {
    const t = getTool("reminder.ics")!;
    const a = t.args.parse(args);
    expect(t.summary!(a)).toMatch(/Physio/);
    expect(t.summary!(a)).toMatch(/Tuesday, 3 November 2026/);
    expect(t.summary!(a)).toMatch(/2:30 pm/);
    // The date in words is the first thing on the card.
    expect(t.preview!(a).split("\n")[0]).toBe("Tuesday, 3 November 2026 at 2:30 pm");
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

  it("refuses a number nobody gave, with a plain ask", async () => {
    const err = await run("handoff.call", { ...args, to: "555 999 1234" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ToolError);
    expect((err as Error).message).toContain("Ask the person for the number.");
    const t = getTool("handoff.call")!;
    await expect(t.precheck!(t.args.parse({ ...args, to: "555 999 1234" }), ctx())).rejects.toThrow(/Ask the person for the number/);
  });

  it("refuses a number that is not one", async () => {
    await expect(run("handoff.call", { ...args, to: "javascript:alert(1)" })).rejects.toBeInstanceOf(ToolError);
    await expect(run("handoff.call", { ...args, to: "" })).rejects.toThrow();
  });

  it("refuses a line too long to say, and puts every line on the card to be ticked", async () => {
    const t = getTool("handoff.call")!;
    await expect(t.precheck!(t.args.parse({ ...args, script: ["One two three four five six seven eight nine ten eleven twelve thirteen."] }), ctx())).rejects.toBeInstanceOf(ToolError);
    await expect(t.precheck!(t.args.parse(args), ctx())).resolves.toBeUndefined();
    expect(t.lines!(t.args.parse({ ...args, script: ["It is for warfarin."] }))).toEqual(["It is for warfarin."]);
    expect(t.withLines!(t.args.parse(args), ["Hello."])).toMatchObject({ script: ["Hello."] });
  });

  it("is external, and its card shows the number and every line", () => {
    const t = getTool("handoff.call")!;
    const a = t.args.parse(args);
    expect(t.summary!(a)).toBe("Call +1 (555) 010-0100 from your phone. Your lines are ready.");
    expect(t.preview!(a)).toContain("Call +1 (555) 010-0100");
    expect(t.preview!(a)).toContain("2. I use this device to talk.");
  });
});

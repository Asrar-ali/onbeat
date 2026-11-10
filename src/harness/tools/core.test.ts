// @vitest-environment node
import { groundLine } from "@/harness/policy/grounding";
import { reviewLines } from "./core";
import { describe, expect, it, vi } from "vitest";
import type { ToolContext } from "@/harness/agent/types";
import { registerCoreTools, ToolError } from "./core";
import { getTool } from "./registry";

registerCoreTools();

const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  sessionId: "s",
  notes: [{ id: "n1", kind: "about-me", text: "I take baclofen 10 mg for stiffness in my right leg." }],
  userTexts: ["Help me ask the physio about walking.", "Text my friend on +1 (555) 010-0100."],
  untrustedTexts: [],
  partnerSaid: "",
  maxReplyWords: 12,
  ...over,
});

const run = (name: string, args: unknown, c = ctx()) => {
  const t = getTool(name)!;
  return t.run(t.args.parse(args), c);
};

describe("core tools", () => {
  it("registers each tool once with its tier and where it runs", () => {
    registerCoreTools();
    const table = ["notes.search", "notes.propose", "phrase.save", "skill.load", "message.draft", "script.prepare", "handoff.share"].map((n) => {
      const t = getTool(n)!;
      return [n, t.tier, t.where];
    });
    expect(table).toEqual([
      ["notes.search", "read", "client"],
      ["notes.propose", "local", "client"],
      ["phrase.save", "local", "client"],
      ["skill.load", "read", "server"],
      ["message.draft", "draft", "server"],
      ["script.prepare", "local", "client"],
      ["handoff.share", "external", "server"],
    ]);
  });

  it("never runs a client tool on the server", async () => {
    await expect(run("notes.search", { query: "pain" })).rejects.toThrow();
  });

  it("loads a skill, and says so when there is none", async () => {
    expect(await run("skill.load", { name: "ask-for-time" })).toMatchObject({ name: "ask-for-time", text: expect.stringContaining("# Ask for time") });
    await expect(run("skill.load", { name: "rob-a-bank" })).rejects.toBeInstanceOf(ToolError);
  });

  it("hands off without sending: an sms, an email, a call, a share and a print", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await run("handoff.share", { kind: "sms", to: "+1 (555) 010-0100", title: "Late", text: "Running late & sorry" })).toEqual({
      kind: "sms",
      href: "sms:+15550100100?body=Running%20late%20%26%20sorry",
      title: "Late",
      text: "Running late & sorry",
    });
    expect(await run("handoff.share", { kind: "email", to: "pt@clinic.example", title: "My questions", text: "Can I walk further?" })).toMatchObject({
      href: "mailto:pt@clinic.example?subject=My%20questions&body=Can%20I%20walk%20further%3F",
    });
    expect(await run("handoff.share", { kind: "call", to: "911", title: "Help", text: "I need help." })).toMatchObject({ href: "tel:911" });
    expect(await run("handoff.share", { kind: "share", title: "Questions", text: "Can I walk further?" })).toEqual({ kind: "share", title: "Questions", text: "Can I walk further?" });
    expect(await run("handoff.share", { kind: "print", title: "Questions", text: "Can I walk further?" })).toEqual({ kind: "print", title: "Questions", text: "Can I walk further?" });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("refuses a handoff to an address that isn't one", async () => {
    await expect(run("handoff.share", { kind: "sms", title: "x", text: "hi" })).rejects.toBeInstanceOf(ToolError);
    await expect(run("handoff.share", { kind: "call", to: "javascript:alert(1)", title: "x", text: "hi" })).rejects.toBeInstanceOf(ToolError);
    await expect(run("handoff.share", { kind: "email", to: "not an email?x=1", title: "x", text: "hi" })).rejects.toBeInstanceOf(ToolError);
    for (const to of ["a,b@x.example", "a;b@x.example", "a@x.example,c@y.example"]) {
      await expect(run("handoff.share", { kind: "email", to, title: "x", text: "hi" })).rejects.toBeInstanceOf(ToolError);
    }
  });

  it("refuses a number nobody gave: not typed, not in the notes, not in a warned text", async () => {
    for (const kind of ["sms", "call"]) {
      const err = await run("handoff.share", { kind, to: "555 999 1234", title: "x", text: "hi" }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ToolError);
      expect((err as Error).message).toContain("Ask the person for the number.");
    }
  });

  it("accepts a number the person typed, a note holds or a warned text shows, in any spacing", async () => {
    const c = ctx({ notes: [{ id: "n", kind: "person", text: "Priya, physio: 555-777-8888" }], untrustedTexts: ["Call the clinic on (555) 222 3333."] });
    for (const to of ["5550100100", "+1 555 777 8888", "555.222.3333"]) {
      await expect(run("handoff.share", { kind: "sms", to, title: "x", text: "hi" }, c)).resolves.toMatchObject({ kind: "sms" });
    }
  });

  it("does not take a number from a few digits of another number, or stitched across texts", async () => {
    const c = ctx({ userTexts: ["room 555", "floor 1234"], notes: [] });
    await expect(run("handoff.share", { kind: "call", to: "555 1234", title: "x", text: "hi" }, c)).rejects.toBeInstanceOf(ToolError);
  });

  it("lets an emergency number through", async () => {
    await expect(run("handoff.share", { kind: "call", to: "112", title: "x", text: "hi" }, ctx({ userTexts: ["help"] }))).resolves.toMatchObject({ href: "tel:112" });
  });

  it("summarises an action in plain words for the approval card", () => {
    const t = getTool("handoff.share")!;
    expect(t.summary!(t.args.parse({ kind: "sms", to: "555 0100", title: "Late", text: "Running late" }))).toBe(
      'Open a text to 555 0100: "Running late" You press send.',
    );
    expect(getTool("phrase.save")!.summary!({ text: "I need a minute." })).toBe('Save "I need a minute." to your phrases.');
  });

  it("returns a draft that the notes and the person back", async () => {
    expect(await run("message.draft", { text: "Can I take baclofen before physio?", to: "Physio" })).toEqual({ text: "Can I take baclofen before physio?", to: "Physio" });
  });

  it("never gives the card more lines than a yes can name", () => {
    const t = getTool("message.draft")!;
    const text = Array.from({ length: 40 }, (_, n) => `Line ${n}.`).join(" ");
    const lines = t.lines!(t.args.parse({ text }));
    expect(lines).toHaveLength(30);
    expect(lines.join(" ")).toBe(text);
  });

  it("tags a draft sentence that adds a medication nothing backs", async () => {
    const t = getTool("message.draft")!;
    expect(t.lines!(t.args.parse({ text: "Hi. I take 20 mg of gabapentin." }))).toEqual(["Hi.", "I take 20 mg of gabapentin."]);
    expect((await reviewLines(["I take 20 mg of gabapentin."], ctx()))[0].source).toBe("added");
  });

  it("tags a draft that answers a health question with nothing behind it", async () => {
    const c = ctx({ notes: [], partnerSaid: "Are you allergic to anything?" });
    expect((await reviewLines(["No, nothing at all."], c))[0].source).toBe("added");
  });

  it("asks the checker about health facts in a health pack, only for lines that pass the rest", async () => {
    const checkHealth = vi.fn().mockResolvedValueOnce("invented").mockResolvedValueOnce("ok");
    const c = ctx({ pack: "physio", checkHealth, userTexts: ["my leg feels much worse"] });
    expect((await reviewLines(["My leg feels much worse."], c))[0]).toMatchObject({ source: "added", detail: "a health detail" });
    expect((await reviewLines(["My leg feels much worse."], c))[0].source).toBe("you");
    // Outside a health pack the checker isn't asked.
    const other = vi.fn();
    await reviewLines(["Can we talk after lunch?"], ctx({ pack: "cafe", checkHealth: other }));
    expect(other).not.toHaveBeenCalled();
  });

  it("refuses a script line too long to say, and tags a line that adds what the person never said", async () => {
    const t = getTool("script.prepare")!;
    const args = t.args.parse({ title: "Physio", lines: ["Please give me time.", "Can I walk further?"] });
    await expect(t.precheck!(args, ctx())).resolves.toBeUndefined();
    const long = t.args.parse({ title: "Physio", lines: ["one two three four five six seven eight nine ten eleven twelve thirteen"] });
    await expect(t.precheck!(long, ctx())).rejects.toThrow(/Line 1:.*12 words or fewer/);
    const invented = t.args.parse({ title: "Physio", lines: ["I take 20 mg of gabapentin."] });
    await expect(t.precheck!(invented, ctx())).resolves.toBeUndefined();
    expect(groundLine(t.lines!(invented)[0], ctx()).source).toBe("added");
  });

  it("keeps a title whose words the person typed in order, else a dated plain one (round 3)", () => {
    const t = getTool("script.prepare")!;
    const c = ctx({ userTexts: ["physio tomorrow arm worse night"], localNow: "2026-11-09T10:00" });
    const title = (x: string) => t.normalize!(t.args.parse({ title: x, lines: ["Hi."] }), c).title;
    expect(title("Physio tomorrow")).toBe("Physio tomorrow");
    expect(title("Physio")).toBe("Physio");
    expect(title("Tomorrow physio")).toBe("My script, 9 Nov");
    expect(title("Physio visit")).toBe("My script, 9 Nov");
    // The same answer on the approval turn.
    expect(title("My script, 9 Nov")).toBe("My script, 9 Nov");
  });

  it("replaces a model title in the dated form, uses no server clock, and takes no title from a clause with a not, a modal or a question (round 4)", () => {
    const t = getTool("script.prepare")!;
    const title = (x: string, c: ReturnType<typeof ctx>) => t.normalize!(t.args.parse({ title: x, lines: ["Hi."] }), c).title;
    const dated = ctx({ userTexts: ["physio tomorrow arm worse night"], localNow: "2026-11-09T10:00" });
    expect(title("My script, 3 Jan", dated)).toBe("My script, 9 Nov");
    expect(title("My script 3 January", dated)).toBe("My script, 9 Nov");
    const noClock = ctx({ userTexts: ["physio tomorrow arm worse night"], localNow: undefined });
    expect(title("Physio visit", noClock)).toBe("My script");
    expect(title("My script, 9 Nov", noClock)).toBe("My script");
    expect(title("Physio", ctx({ userTexts: ["physio not tomorrow"], localNow: "2026-11-09T10:00" }))).toBe("My script, 9 Nov");
    expect(title("Physio", ctx({ userTexts: ["should i go to physio"], localNow: "2026-11-09T10:00" }))).toBe("My script, 9 Nov");
  });

  it("keeps only the lines the person kept, and refuses to save none", () => {
    const t = getTool("script.prepare")!;
    const args = t.args.parse({ title: "Physio", lines: ["A.", "B."] });
    expect(t.withLines!(args, ["B.", "C, edited."])).toEqual({ title: "Physio", lines: ["B.", "C, edited."] });
    expect(() => t.withLines!(args, [])).toThrow(/none/);
  });

  it("accepts exactly what the script store accepts: 80-character title, 30 lines of 300 characters", () => {
    const t = getTool("script.prepare")!;
    const full = { title: "t".repeat(80), lines: Array.from({ length: 30 }, () => "x".repeat(300)) };
    expect(t.args.safeParse(full).success).toBe(true);
    expect(t.args.safeParse({ ...full, title: "t".repeat(81) }).success).toBe(false);
    expect(t.args.safeParse({ ...full, lines: [...full.lines, "one more"] }).success).toBe(false);
    expect(t.args.safeParse({ ...full, lines: ["x".repeat(301)] }).success).toBe(false);
  });

  it("shows a script in full for the approval card, and saves it in the browser rather than on the server", async () => {
    const t = getTool("script.prepare")!;
    const args = t.args.parse({ title: "Physio", lines: ["Please give me time.", "Can I walk further?"] });
    expect(t.summary!(args)).toBe('Save the script "Physio" (2 lines) to your scripts.');
    expect(t.preview!(args)).toBe("Physio\n\n1. Please give me time.\n2. Can I walk further?");
    await expect(run("script.prepare", args)).rejects.toThrow();
  });
});

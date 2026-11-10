// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { ToolContext } from "@/harness/agent/types";
import { groundLine } from "@/harness/policy/grounding";
import { SOURCE_LABEL, tickedByDefault } from "@/harness/policy/lines";
import { groundSources, registerCoreTools, reviewLines } from "./core";
import { instructionOf, isInstructionLine, leadOf, NO_DRAFT, statesUntyped } from "./own-draft";
import { getTool } from "./registry";

registerCoreTools();
const INPUT = "physio tomorrow arm worse night";
const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({ sessionId: "s", notes: [], userTexts: [INPUT], untrustedTexts: [], partnerSaid: "", maxReplyWords: 12, ...over });

async function card(tool: string, text: string, c = ctx()) {
  const def = getTool(tool)!;
  const args = def.normalize!(def.args.parse({ title: "Note", kind: "share", text }), c);
  const lines = def.lines!(args, c);
  return { lines, items: await reviewLines(lines, c), notice: def.notice!(def.args.parse({ title: "Note", kind: "share", text }), c) };
}

describe.each(["message.draft", "handoff.share"])("%s offers the person's own turn first", (tool) => {
  it("ticks only the person's input, never the model's lines", async () => {
    const { items } = await card(tool, "I'm tired. Can we take a break?");
    expect(items[0]).toEqual({ text: INPUT, source: "you" });
    expect(items.filter(tickedByDefault).map((i) => i.text)).toEqual([INPUT]);
    expect(items.map((i) => i.text).join(" ")).not.toMatch(/tired/);
  });

  it("drops symptoms, times and feelings the person did not type, keeps the rest unticked", async () => {
    const { items } = await card(tool, "My leg has been numb since Monday. I feel scared. Please can we talk about my arm?");
    expect(items.map((i) => i.text)).toEqual([INPUT, "Please can we talk about my arm?"]);
    expect(items[1].source).toBe("added");
  });

  it("says so when no model line survives, and keeps the typed text", async () => {
    const r = await card(tool, "I'm tired and in pain.");
    expect(r.notice).toBe(NO_DRAFT);
    expect(r.items).toEqual([{ text: INPUT, source: "you" }]);
  });

  it("is steady when run twice and keeps a multi-sentence turn as one line", async () => {
    const c = ctx({ userTexts: ["Physio tomorrow. Arm worse at night."] });
    const def = getTool(tool)!;
    const once = def.normalize!(def.args.parse({ title: "x", kind: "share", text: "Can we start with my arm?" }), c);
    expect(def.normalize!(once, c)).toEqual(once);
    expect(def.lines!(once, c)).toEqual(["Physio tomorrow. Arm worse at night.", "Can we start with my arm?"]);
    expect(groundLine("Physio tomorrow. Arm worse at night.", groundSources(c)).source).toBe("you");
  });
});

it("a turn that is only a confirmation leaves the draft as the model wrote it when nothing earlier says anything", () => {
  const def = getTool("message.draft")!;
  const args = def.args.parse({ text: "Can we meet at nine?" });
  expect(def.normalize!(args, ctx({ userTexts: ["yes"] })).text).toBe("Can we meet at nine?");
});

const FIVE = ["I'm tired. Can we take a break?", "Can we slow down, please?", "I need to stop for today.", "Talking takes a lot of energy for me.", "Can we finish this another time?"];

describe("fix round 1", () => {
  const review = async (tool: string, args: Record<string, unknown>, c = ctx()) => {
    const def = getTool(tool)!;
    const parsed = def.args.parse(args);
    const notice = def.notice?.(parsed, c);
    const normal = def.normalize ? def.args.parse(def.normalize(parsed, c)) : parsed;
    const lines = def.lines!(normal, c);
    return { lines, items: await reviewLines(lines, c), notice, args: normal };
  };

  it("script.prepare: only the person's text is ticked, the walkthrough's five invented lines are dropped or unticked", async () => {
    const r = await review("script.prepare", { title: "Physio", lines: FIVE });
    expect(r.items[0]).toEqual({ text: INPUT, source: "you" });
    expect(r.items.filter(tickedByDefault).map((i) => i.text)).toEqual([INPUT]);
    expect(r.items.map((i) => i.text).join(" ")).not.toMatch(/tired|today/);
    expect(getTool("script.prepare")!.normalize!(r.args, ctx())).toEqual(r.args);
  });

  it("script.prepare: says so when every line is dropped, keeps the typed text", async () => {
    const r = await review("script.prepare", { title: "Physio", lines: ["I'm tired.", "I am in pain today."] });
    expect(r.items).toEqual([{ text: INPUT, source: "you" }]);
    expect(r.notice).toBe(NO_DRAFT);
  });

  it.each(["phrase.save", "notes.propose"])("%s: the person's turn is the ticked first line", async (tool) => {
    const r = await review(tool, { text: "I'm tired. Please slow down." });
    expect(r.items[0]).toEqual({ text: INPUT, source: "you" });
    expect(r.items.filter(tickedByDefault).map((i) => i.text)).toEqual([INPUT]);
  });

  describe.each(["message.draft", "handoff.share"])("%s with an instruction as the last turn", (tool) => {
    const args = (text: string) => ({ kind: "share", title: "x", text });
    it("never pre-ticks a slash command; offers what follows it, unticked", async () => {
      const r = await review(tool, args("Can I walk further?"), ctx({ userTexts: ["/share Can I walk further?"] }));
      expect(r.items).toEqual([{ text: "Can I walk further?", source: expect.stringMatching(/added|notes/), ...(r.items[0].detail ? { detail: r.items[0].detail } : {}) }]);
      expect(r.items.some(tickedByDefault)).toBe(false);
    });
    it("offers the content after the recipient, unticked", async () => {
      const r = await review(tool, args("Running late."), ctx({ userTexts: ["text my daughter I'm late"] }));
      expect(r.items[0].text).toBe("I'm late");
      expect(r.items.some(tickedByDefault)).toBe(false);
    });
    it("with no content keeps the typed words unticked and says no draft could be made", async () => {
      const c = ctx({ userTexts: ["text my daughter"] });
      const r = await review(tool, args("I'm tired today."), c);
      expect(r.items[0].text).toBe("text my daughter");
      expect(r.items.some(tickedByDefault)).toBe(false);
      expect(getTool(tool)!.notice!(getTool(tool)!.args.parse(args("I'm tired today.")), c)).toBe(NO_DRAFT);
    });
  });

  it("keeps the person's turn and the model's sentences on separate lines, and joins them as sentences", () => {
    const def = getTool("message.draft")!;
    const c = ctx();
    const normal = def.normalize!(def.args.parse({ text: "Can we start with my arm?" }), c);
    expect(def.lines!(normal, c)).toEqual([INPUT, "Can we start with my arm?"]);
    expect(def.withLines!(normal, [INPUT, "Can we start with my arm?"]).text).toBe(`${INPUT}. Can we start with my arm?`);
    expect(def.withLines!(normal, [INPUT]).text).toBe(INPUT);
  });
});

it("a lead too long for a script line: the typed turn is one unticked line, the model lines are dropped, and the notice says so", async () => {
  const def = getTool("script.prepare")!;
  const c = ctx({ maxReplyWords: 3 });
  const args = def.args.parse({ title: "x", lines: ["I'm tired.", "Can we slow down?"] });
  const out = def.normalize!(args, c) as { lines: string[] };
  expect(out.lines).toEqual([INPUT]);
  expect(def.notice!(args, c)).toBe(NO_DRAFT);
  await expect(def.precheck!(out as never, c, "propose")).resolves.toBeUndefined();
  await expect(def.precheck!(out as never, c, "chosen")).rejects.toThrow(/words long/);
  const items = await reviewLines(out.lines, c, { maxWords: 3 });
  expect(items.some(tickedByDefault)).toBe(false);
  expect(items[0].text).toBe(INPUT);
});

describe("instructions with a lead-in are never ticked (round 2)", () => {
  it.each([
    "help me write what to tell my physio about my arm",
    "Can you help me write what to tell my physio about my arm",
    "could you write what to tell my physio",
    "please write what to say to my doctor",
    "I want to tell my physio about my arm",
    "I need to text my daughter that I am late",
    "I'd like to write a note for the doctor",
    "please help me draft a message to Priya",
  ])("is an instruction: %s", (turn) => {
    expect(instructionOf(turn)).not.toBeNull();
    expect(isInstructionLine(turn, [turn])).toBe(true);
    expect(leadOf([turn])?.instruction).toBe(true);
  });

  it("keeps a plain statement as the person's own, ticked", () => {
    for (const turn of ["my arm is worse at night", "I want my arm to stop hurting", "I need more time"]) {
      expect(instructionOf(turn)).toBeNull();
      expect(isInstructionLine(turn, [turn])).toBe(false);
    }
  });
});

async function scriptCard(lines: string[], c: ToolContext) {
  const def = getTool("script.prepare")!;
  const args = def.normalize!(def.args.parse({ title: "My script", lines }), c);
  return { items: await reviewLines(def.lines!(args, c), c) };
}

describe("a confirmation turn never leads the card", () => {
  const live = ["physio tomorrow arm worse night", "yes make the script"];

  it("leads with the earlier turn, unticked, labelled as earlier", async () => {
    const c = ctx({ userTexts: live });
    const { items } = await scriptCard(["I will say hello."], c);
    expect(items[0]).toEqual({ text: "physio tomorrow arm worse night", source: "earlier" });
    expect(tickedByDefault(items[0])).toBe(false);
    expect(SOURCE_LABEL.earlier).toBe("You said this earlier");
    expect(items.some((i) => /make the script/i.test(i.text))).toBe(false);
    expect(items.filter(tickedByDefault)).toEqual([]);
  });

  it("skips earlier confirmations too, and has no lead when nothing earlier says anything", () => {
    expect(leadOf(["my arm hurts", "ok", "yes do it"])?.lead).toBe("my arm hurts");
    expect(leadOf(["yes make the script"])?.empty).toBe(true);
  });

  it.each(["yes", "yeah please", "okay", "sure, go ahead", "no", "nope", "do it", "make the script", "create a script", "prepare it", "yes please prepare it"])("treats %j as an instruction without content", (t) => {
    expect(instructionOf(t)).toEqual({});
  });

  it.each(["no my arm hurts", "do I need surgery", "yes my leg is numb", "start of the pain was Monday"])("does not take %j for an instruction", (t) => {
    expect(instructionOf(t)).toBeNull();
  });

  it("keeps the content after the verb", () => {
    expect(instructionOf("help me write what to tell my physio")?.content).toBe("what to tell my physio");
  });
});

describe("a model line stating a feeling the person did not type", () => {
  it.each(["I'm concerned about the impact on my sleep.", "I am worried.", "I feel anxious.", "I'm scared.", "I'm upset.", "I'm frustrated.", "I'm afraid."])("%s is dropped", (s) => {
    expect(statesUntyped(s, [INPUT])).toBe(true);
  });
});

describe("fix round 1: only a whole-turn command is a command", () => {
  it.each(["Do my exercises make it worse?", "Do the stretches help?", "Make it stop", "Start the session slower"])("%j stays the person's own words, ticked as the last turn", async (t) => {
    expect(instructionOf(t)).toBeNull();
    const c = ctx({ userTexts: [t] });
    const { items } = await card("message.draft", "Hello there.", c);
    expect(items[0]).toEqual({ text: t, source: "you" });
  });

  it.each(["yes make the script", "make it", "do it please", "write the note", "Prepare the list now.", "yes, create a card"])("%j is a command without content", (t) => {
    expect(instructionOf(t)).toEqual({});
  });

  it("a command with a that-clause keeps the word boundary", () => {
    expect(instructionOf("tell Raj what thatcher said")?.content).toBe("what thatcher said");
  });
});

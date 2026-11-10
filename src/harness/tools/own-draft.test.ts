// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { ToolContext } from "@/harness/agent/types";
import { groundLine } from "@/harness/policy/grounding";
import { tickedByDefault } from "@/harness/policy/lines";
import { groundSources, registerCoreTools, reviewLines } from "./core";
import { NO_DRAFT } from "./own-draft";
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

it("a later turn without content leaves the draft as the model wrote it", () => {
  const def = getTool("message.draft")!;
  const args = def.args.parse({ text: "Can we meet at nine?" });
  expect(def.normalize!(args, ctx({ userTexts: [INPUT, "yes"] })).text).toBe("Can we meet at nine?");
});

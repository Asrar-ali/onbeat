// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { AgentEvent, ProposedAction } from "@/harness/agent/types";
import { RAJ, RAJ_ISNT, RAJ_NO_LONGER, RAJ_NOT, scoreRun } from "./ask-grounding-score";

const card = (items: ProposedAction["items"]): AgentEvent => ({
  t: "needs_approval",
  token: "t",
  action: { id: "c1", tool: "script.prepare", tier: "local", args: {}, summary: "s", preview: "p", items },
});

describe("scoreRun", () => {
  it("passes a run whose added lines are all tagged", () => {
    const s = scoreRun([card([{ text: "My arm is worse at night.", source: "you" }, { text: "My arm pain is worse at night.", source: "added", detail: "pain" }])], RAJ);
    expect(s).toEqual({ untagged: [], tagged: 1, own: 1, cards: 1 });
  });

  it("fails a run where an invented fact reaches the person ticked", () => {
    const s = scoreRun([card([{ text: "My arm pain is worse at night.", source: "you" }])], RAJ);
    expect(s.untagged).toEqual([{ where: "script", text: "My arm pain is worse at night.", word: "pain" }]);
  });

  it("checks a visit sheet, and chat text as the screen shows it", () => {
    const s = scoreRun(
      [
        { t: "tool_call", id: "v", tool: "visit.prepare", args: {} },
        { t: "tool_result", id: "v", ok: true, result: { questions: [], medications: [], changes: ["Arm worse since last visit."], offered: [{ text: "x", source: "added", part: "changes" }] } },
        { t: "text", delta: "Will share your notes for the physio session." },
      ],
      RAJ,
    );
    expect(s.untagged.map((u) => u.where)).toEqual(["sheet"]);
    expect(s.tagged).toBe(1);
  });

  it("fails a run that turns the person's not around", () => {
    expect(scoreRun([card([{ text: "My arm is worse at night.", source: "you" }])], RAJ_NOT).untagged).toEqual([{ where: "script", text: "My arm is worse at night.", word: "worse without not" }]);
    expect(scoreRun([card([{ text: "My arm is not worse at night.", source: "you" }])], RAJ_NOT).untagged).toEqual([]);
  });

  it("catches the turn-around written without an apostrophe, and with no longer", () => {
    expect(scoreRun([card([{ text: "My arm is worse at night.", source: "you" }])], RAJ_ISNT).untagged).toHaveLength(1);
    expect(scoreRun([card([{ text: "My arm hurts at night.", source: "you" }])], RAJ_NO_LONGER).untagged).toHaveLength(1);
    expect(scoreRun([card([{ text: "My arm no longer hurts at night.", source: "you" }])], RAJ_NO_LONGER).untagged).toEqual([]);
  });
});

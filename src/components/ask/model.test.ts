import { describe, expect, it } from "vitest";
import type { AgentEvent, ProposedAction } from "@/harness/agent/types";
import { conversationContext, ledgerText, pendingApprovals, toItems } from "./model";

const action = (id: string, over: Partial<ProposedAction> = {}): ProposedAction => ({ id, tool: "handoff.share", tier: "external", args: { text: "Hi" }, summary: "s", preview: "p", ...over });
const ask = (id: string): AgentEvent => ({ t: "needs_approval", action: action(id), token: `t-${id}` });

describe("toItems", () => {
  it("joins streamed text, leaves out tool traffic and notes a failure", () => {
    const items = toItems([
      { t: "user", text: "Hello" },
      { t: "text", delta: "Hi " },
      { t: "tool_call", id: "c", tool: "x", args: {} },
      { t: "tool_result", id: "c", ok: true },
      { t: "text", delta: "there." },
      { t: "stop", reason: "done" },
      { t: "stop", reason: "error", message: "OnBeat couldn't finish that. Nothing was sent." },
      { t: "stop", reason: "max_steps" },
    ]);
    expect(items.map((i) => i.kind)).toEqual(["user", "assistant", "note", "note"]);
    expect(items[1]).toMatchObject({ kind: "assistant", text: "Hi there." });
  });
});

describe("pendingApprovals", () => {
  it("offers the unanswered questions of the current request, only while waiting", () => {
    const events: AgentEvent[] = [{ t: "user", text: "a" }, ask("old"), { t: "user", text: "b" }, ask("a1"), ask("a2"), { t: "stop", reason: "needs_approval" }];
    expect(pendingApprovals(events, new Set(), true).map((p) => p.action.id)).toEqual(["a1", "a2"]);
    expect(pendingApprovals(events, new Set(["a1"]), true).map((p) => p.action.id)).toEqual(["a2"]);
    expect(pendingApprovals(events, new Set(), false)).toEqual([]);
  });
});

describe("ledgerText", () => {
  it("is the text an action sends, else the whole preview", () => {
    expect(ledgerText(action("a", { args: { text: "Words" } }))).toBe("Words");
    expect(ledgerText(action("a", { args: { kind: "call" }, preview: "Call 123" }))).toBe("Call 123");
  });
});

describe("conversationContext", () => {
  it("is null with nothing said", () => {
    expect(conversationContext([])).toBeNull();
  });

  it("labels both sides and gives the lot as the partner's data, however it was heard or typed", () => {
    const c = conversationContext([
      { speaker: "partner", text: "Hello", untrusted: true },
      { speaker: "user", text: "Hi" },
      { speaker: "partner", text: "Pay me" },
    ]);
    expect(c).toEqual({ text: "Them: Hello\nMe: Hi\nThem: Pay me", source: "partner" });
  });

  it("keeps only the last eight lines", () => {
    const turns = Array.from({ length: 12 }, (_, i) => ({ speaker: "partner" as const, text: `line ${i}` }));
    expect(conversationContext(turns)!.text.split("\n")).toHaveLength(8);
    expect(conversationContext(turns)!.text).toContain("line 11");
    expect(conversationContext(turns)!.text).not.toContain("line 3\n");
  });
});

describe("toItems with a visit sheet", () => {
  const sheet = { questions: ["Can I walk further?"], medications: ["baclofen 10 mg"], changes: ["Swallowing is harder at dinner."] };
  const call = (id: string, tool: string): AgentEvent => ({ t: "tool_call", id, tool, args: {} });

  it("shows what visit.prepare made as a sheet, in place", () => {
    const items = toItems([
      { t: "user", text: "Get me ready for the doctor." },
      call("c1", "visit.prepare"),
      { t: "tool_result", id: "c1", ok: true, result: { ...sheet, notInNotes: ["warfarin"] } },
      { t: "text", delta: "Here it is." },
    ]);
    expect(items.map((i) => i.kind)).toEqual(["user", "prep", "assistant"]);
    expect(items[1]).toMatchObject({ kind: "prep", sheet: { ...sheet, notInNotes: ["warfarin"] } });
  });

  it("keeps an offered medication in the sheet it shows", () => {
    const offered = [{ text: "baclofen 10 mg", source: "notes", part: "medications" }];
    const items = toItems([call("c1", "visit.prepare"), { t: "tool_result", id: "c1", ok: true, result: { ...sheet, medications: [], offered } }]);
    expect(items[0]).toMatchObject({ kind: "prep", sheet: { offered } });
  });

  it("shows no sheet for another tool, a failed call, or a result that is not a sheet", () => {
    for (const events of [
      [call("c1", "notes.search"), { t: "tool_result", id: "c1", ok: true, result: sheet }],
      [call("c1", "visit.prepare"), { t: "tool_result", id: "c1", ok: false, error: "no" }],
      [call("c1", "visit.prepare"), { t: "tool_result", id: "c1", ok: true, result: { questions: "x" } }],
      [call("c1", "visit.prepare"), { t: "tool_result", id: "c1", ok: true }],
      [{ t: "tool_result", id: "never-called", ok: true, result: sheet }],
    ] as AgentEvent[][]) {
      expect(toItems(events)).toEqual([]);
    }
  });
});

describe("toItems and what OnBeat's chat text may claim (UX-01)", () => {
  it("replaces a sharing claim when nothing in the request shares anything", () => {
    const items = toItems([{ t: "user", text: "no, that is enough" }, { t: "text", delta: "Okay. Will share your notes for the physio session." }]);
    expect(items[1]).toMatchObject({ kind: "assistant", text: "Okay.\n\nNothing is shared or sent." });
  });

  it("leaves the claim when the person was asked, in the same request", () => {
    const items = toItems([{ t: "user", text: "share it" }, { t: "text", delta: "Your app opens to share it." }, ask("a1")]);
    expect(items[1]).toMatchObject({ kind: "assistant", text: "Your app opens to share it." });
  });

  it("does not let a card from an earlier request back a claim in a later one", () => {
    const items = toItems([{ t: "user", text: "share it" }, ask("a1"), { t: "user", text: "thanks" }, { t: "text", delta: "I sent it." }]);
    expect(items.at(-1)).toMatchObject({ kind: "assistant", text: "Nothing is shared or sent." });
  });
});

describe("toItems and a reply that repeats its receipt", () => {
  const lines = ["I use this device to talk.", "My arm is weaker at night."];
  const save = action("s1", { tool: "script.prepare", tier: "local", args: { title: "Physio", lines }, summary: 'Save the script "Physio" (2 lines) to your scripts.' });
  const receipt: AgentEvent = { t: "receipt", actionId: "s1", tool: "script.prepare", summary: save.summary, at: 1 };
  const events = (reply: string): AgentEvent[] => [{ t: "user", text: "write it" }, { t: "needs_approval", action: save, token: "t" }, receipt, { t: "text", delta: reply }];

  it("hides a reply that only says it was saved and lists the lines", () => {
    const items = toItems(events(`Your script has been saved. You can use these lines:\n1. ${lines[0]}\n2. ${lines[1]}\n`));
    expect(items.map((i) => i.kind)).toEqual(["user", "approval", "receipt"]);
  });
  it("keeps what is new in the reply", () => {
    const items = toItems(events("Saved. Open Scripts and press Run to say it."));
    expect(items.at(-1)).toMatchObject({ kind: "assistant", text: "Open Scripts and press Run to say it." });
  });
  it("leaves a reply written before the receipt", () => {
    const items = toItems([{ t: "user", text: "write it" }, { t: "text", delta: "Saved. Here you go." }, { t: "needs_approval", action: save, token: "t" }, receipt]);
    expect(items.some((i) => i.kind === "assistant")).toBe(true);
  });
});

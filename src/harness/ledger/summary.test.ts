import { describe, expect, it } from "vitest";
import type { LedgerEntry } from "./ledger";
import { sessionsCsv, summarizeSessions, SESSION_GAP_MS } from "./summary";

const T0 = 1_800_000_000_000;
const MIN = 60_000;
const hash = "a".repeat(64);
const line = (at: number, how: LedgerEntry["how"], over: Partial<LedgerEntry> = {}): LedgerEntry => ({ at, kind: "spoken", how, aiDrafted: false, textHash: hash, ...over });
const action = (at: number): LedgerEntry => ({ at, kind: "action", how: "agent-approved", aiDrafted: true, tool: "handoff.share", textHash: hash });

describe("summarizeSessions", () => {
  it("is empty when nothing was recorded", () => {
    expect(summarizeSessions([], [])).toEqual([]);
  });

  it("counts lines by how they were made and sums duration from first to last item", () => {
    const [s] = summarizeSessions(
      [
        line(T0, "picked", { aiDrafted: true, replyMs: 4000 }),
        line(T0 + MIN, "typed", { replyMs: 8000 }),
        line(T0 + 2 * MIN, "quick"),
        line(T0 + 3 * MIN, "keywords", { aiDrafted: true }),
        line(T0 + 9 * MIN, "script"),
        action(T0 + 10 * MIN),
      ],
      [],
    );
    expect(s.linesSpoken).toBe(5);
    expect(s.how).toEqual({ reply: 1, typed: 1, quick: 1, words: 1, script: 1 });
    expect(s.aiDraftedLines).toBe(2);
    expect(s.startedAt).toBe(T0);
    expect(s.durationMs).toBe(10 * MIN);
    expect(s.asksApproved).toBe(1);
  });

  it("takes the median reply time over the lines that have one, and null when none do", () => {
    const [a] = summarizeSessions([line(T0, "picked", { replyMs: 2000 }), line(T0 + MIN, "picked", { replyMs: 10_000 }), line(T0 + 2 * MIN, "picked", { replyMs: 4000 }), line(T0 + 3 * MIN, "typed")], []);
    expect(a.medianReplyMs).toBe(4000);
    expect(a.replySamples).toBe(3);
    const [b] = summarizeSessions([line(T0, "typed")], []);
    expect(b.medianReplyMs).toBeNull();
    expect(b.replySamples).toBe(0);
  });

  it("splits sessions at a long quiet gap and lists the newest first", () => {
    const list = summarizeSessions([line(T0, "typed"), line(T0 + MIN, "typed"), line(T0 + MIN + SESSION_GAP_MS + 1, "typed")], []);
    expect(list).toHaveLength(2);
    expect(list[0].startedAt).toBeGreaterThan(list[1].startedAt);
    expect(list[1].linesSpoken).toBe(2);
    expect(list[0].durationMs).toBe(0);
  });

  it("keeps items within the gap in one session, whatever order they are stored in", () => {
    const list = summarizeSessions([line(T0 + 5 * MIN, "typed"), line(T0, "typed")], []);
    expect(list).toHaveLength(1);
    expect(list[0].durationMs).toBe(5 * MIN);
  });

  it("counts stops and declined asks into the session they happened in", () => {
    const [s] = summarizeSessions(
      [line(T0, "typed"), line(T0 + 5 * MIN, "typed")],
      [
        { at: T0 + MIN, event: "stopped" },
        { at: T0 + 2 * MIN, event: "declined" },
        { at: T0 + 3 * MIN, event: "declined" },
      ],
    );
    expect(s.stops).toBe(1);
    expect(s.asksDeclined).toBe(2);
  });

  it("never carries any words", () => {
    const list = summarizeSessions([line(T0, "typed", { text: "private words here" })], []);
    expect(JSON.stringify(list)).not.toContain("private");
  });
});

describe("sessionsCsv", () => {
  it("has a heading row, one row per session, plain-language columns and the input method", () => {
    const list = summarizeSessions([line(T0, "picked", { replyMs: 3000 }), line(T0 + 4 * MIN, "typed")], [{ at: T0 + MIN, event: "stopped" }]);
    const csv = sessionsCsv(list, "Touch");
    const rows = csv.trim().split("\r\n");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain("Lines spoken");
    expect(rows[0]).toContain("Median time from when their speech was heard to your reply (seconds)");
    expect(rows[0]).toContain("Input method");
    expect(rows[1]).toContain(",2,");
    expect(rows[1]).toContain("3.0");
    expect(rows[1].endsWith("Touch")).toBe(true);
  });

  it("quotes a value that has a comma", () => {
    expect(sessionsCsv(summarizeSessions([line(T0, "typed")], []), "Touch, then keys").trim().split("\r\n")[1]).toMatch(/"Touch, then keys"$/);
  });

  it("is only the heading row with no sessions", () => {
    expect(sessionsCsv([], "Touch").trim().split("\r\n")).toHaveLength(1);
  });
});

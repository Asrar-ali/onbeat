import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelEntry } from "@/harness/router";

const { rankedFor, completeText } = vi.hoisted(() => ({ rankedFor: vi.fn(), completeText: vi.fn() }));
vi.mock("@/harness/router", () => ({ rankedFor, completeText }));

const entry = { id: "local:test", provider: "local", model: "test" } as ModelEntry;
const body = { keywords: ["tea", "warm"], notes: [], mode: "full" as const };
const cooldown = { isCooling: () => false, block: () => {} };

beforeEach(() => {
  rankedFor.mockReset();
  completeText.mockReset();
  completeText.mockResolvedValue({ entry, text: '{"sentences":["I want warm tea."]}' });
});

describe("expandKeywords", () => {
  it("asks the keywords.expand model first", async () => {
    rankedFor.mockReturnValue([entry]);
    const { expandKeywords } = await import("./expand");
    expect(await expandKeywords(body, { cooldown })).toEqual(["I want warm tea."]);
    expect(completeText).toHaveBeenCalledTimes(1);
    expect(completeText.mock.calls[0][0]).toBe("keywords.expand");
    expect(rankedFor.mock.calls.map((c) => c[0])).toEqual(["keywords.expand"]);
  });

  it("falls back to reply.fast when nothing is ranked for keywords.expand", async () => {
    rankedFor.mockImplementation((task: string) => (task === "reply.fast" ? [entry] : []));
    const { expandKeywords } = await import("./expand");
    expect(await expandKeywords(body, { cooldown })).toEqual(["I want warm tea."]);
    expect(completeText.mock.calls[0][0]).toBe("reply.fast");
    expect(completeText.mock.calls[0][2].entries).toEqual([entry]);
  });

  it("tells the router when the person is tired or the words are about health", async () => {
    rankedFor.mockReturnValue([entry]);
    const { expandKeywords } = await import("./expand");
    await expandKeywords({ ...body, keywords: ["knee", "hurts"], mode: "minimal" }, { cooldown });
    expect(rankedFor.mock.calls[0][3]).toEqual({ lowEnergy: true, health: true });
    await expandKeywords(body, { cooldown });
    expect(rankedFor.mock.calls[1][3]).toEqual({ lowEnergy: false, health: false });
  });
});

describe("parseSentences", () => {
  it("reads an object, an array, a fenced answer or lines", async () => {
    const { parseSentences } = await import("./expand");
    expect(parseSentences('{"sentences":["A.","B."]}')).toEqual(["A.", "B."]);
    expect(parseSentences('["A.","B."]')).toEqual(["A.", "B."]);
    expect(parseSentences('```json\n{"sentences":["A."]}\n```')).toEqual(["A."]);
    expect(parseSentences("- A.\n* B.\n3) C.")).toEqual(["A.", "B.", "C."]);
    expect(parseSentences("")).toEqual([]);
  });
});

describe("keepSentences: keyword runs and the fallback line", () => {
  it("needs a multi-word keyword as one run, in order", async () => {
    const { hasEveryKeyword } = await import("./expand");
    expect(hasEveryKeyword("It is not pain.", ["not pain"])).toBe(true);
    expect(hasEveryKeyword("Not stiff, but pain.", ["not pain"])).toBe(false);
    expect(hasEveryKeyword("Pain, not.", ["not pain"])).toBe(false);
  });
  it("offers the joined keywords only when they fit one line to say", async () => {
    rankedFor.mockReturnValue([entry]);
    completeText.mockResolvedValue({ entry, text: '{"sentences":[]}' });
    const { expandKeywords } = await import("./expand");
    expect(await expandKeywords({ ...body, keywords: ["night", "stiff", "not pain"], mode: "full" }, { cooldown })).toEqual(["Night. Stiff. Not pain."]);
    const long = ["one two three four", "five six seven eight", "nine ten eleven twelve", "thirteen fourteen"];
    expect(await expandKeywords({ ...body, keywords: long, mode: "minimal" }, { cooldown })).toEqual([]);
  });
});

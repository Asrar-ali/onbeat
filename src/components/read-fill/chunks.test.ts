import { describe, expect, it } from "vitest";
import { chunkPlain, MENTIONS_DOSE } from "./chunks";

describe("chunkPlain", () => {
  it("keeps a short reading as one part", () => {
    expect(chunkPlain("You were in hospital. You are well.")).toEqual(["You were in hospital. You are well."]);
  });

  it("splits a long reading into parts of at most two sentences, in order, losing nothing", () => {
    const plain = "One is here. Two is here. Three is here. Four is here. Five is here.";
    const parts = chunkPlain(plain);
    expect(parts).toEqual(["One is here. Two is here.", "Three is here. Four is here.", "Five is here."]);
    expect(parts.join(" ")).toBe(plain);
  });

  it("does not let two very long sentences share a part", () => {
    const long = (n: string) => `${n} ${"word ".repeat(30).trim()}.`;
    expect(chunkPlain(`${long("A")} ${long("B")}`)).toHaveLength(2);
  });

  it("splits after closing quotes and brackets, and keeps a final piece with no full stop", () => {
    expect(chunkPlain('He said "stop." Then he left (quickly). Bring this letter', 1)).toEqual(['He said "stop."', "Then he left (quickly).", "Bring this letter"]);
  });

  it("returns nothing for blank text", () => {
    expect(chunkPlain("   ")).toEqual([]);
  });
});

describe("MENTIONS_DOSE", () => {
  it("spots doses and not plain numbers", () => {
    expect(MENTIONS_DOSE.test("Take 500 mg twice a day")).toBe(true);
    expect(MENTIONS_DOSE.test("Take 2 tablets at night")).toBe(true);
    expect(MENTIONS_DOSE.test("Return it by May 3")).toBe(false);
  });
});

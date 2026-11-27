// @vitest-environment node
import { randomInt } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { accessEntries } from "./session";

type Row = { label: string; code: string };
type Generator = {
  WORDS: string[];
  makeCode: (rand?: typeof randomInt) => string;
  makeCodes: (count: number, prefix?: string, rand?: typeof randomInt) => Row[];
  csv: (rows: Row[]) => string;
  envValue: (rows: Row[]) => string;
};

async function load(): Promise<Generator> {
  const path = fileURLToPath(new URL("../../../scripts/make-access-codes.mjs", import.meta.url));
  return (await import(/* @vite-ignore */ pathToFileURL(path).href)) as Generator;
}

describe("scripts/make-access-codes.mjs", () => {
  it("has a list of short, plain, distinct lowercase words with enough entropy", async () => {
    const { WORDS } = await load();
    expect(WORDS.length).toBeGreaterThanOrEqual(200);
    expect(new Set(WORDS).size).toBe(WORDS.length);
    for (const w of WORDS) expect(w, w).toMatch(/^[a-z]{3,8}$/);
    // Two different words and four digits.
    expect(Math.log2(WORDS.length * (WORDS.length - 1) * 10_000)).toBeGreaterThanOrEqual(28);
  });

  it("makes word-word-NNNN codes", async () => {
    const { makeCode } = await load();
    for (let i = 0; i < 200; i++) expect(makeCode()).toMatch(/^[a-z]+-[a-z]+-\d{4}$/);
  });

  it("makes unique codes with labels p01..pNN, and a prefix is honoured", async () => {
    const { makeCodes } = await load();
    const rows = makeCodes(40);
    expect(rows).toHaveLength(40);
    expect(rows[0].label).toBe("p01");
    expect(rows[39].label).toBe("p40");
    expect(new Set(rows.map((r) => r.code)).size).toBe(40);
    expect(makeCodes(3, "pilot")[2].label).toBe("pilot03");
    expect(() => makeCodes(0)).toThrow();
    expect(() => makeCodes(5, "Bad Prefix")).toThrow();
  });

  it("prints a CSV and an ACCESS_CODES value that the server reads back", async () => {
    const { makeCodes, csv, envValue } = await load();
    const rows = makeCodes(40);
    const lines = csv(rows).split("\n");
    expect(lines[0]).toBe("label,code");
    expect(lines).toHaveLength(41);
    expect(lines[1]).toBe(`${rows[0].label},${rows[0].code}`);
    const value = envValue(rows);
    expect(value.startsWith("ACCESS_CODES=")).toBe(true);
    const entries = accessEntries({ ACCESS_CODES: value.slice("ACCESS_CODES=".length) });
    expect(entries.map((e) => e.label)).toEqual(rows.map((r) => r.label));
    expect(entries.map((e) => e.norm)).toEqual(rows.map((r) => r.code));
  });

  it("uses crypto randomness (not Math.random)", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(fileURLToPath(new URL("../../../scripts/make-access-codes.mjs", import.meta.url)), "utf8");
    expect(source).toContain("randomInt");
    expect(source).not.toContain("Math.random");
  });
});

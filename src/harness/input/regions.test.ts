import { describe, expect, it } from "vitest";
import { labelOf } from "./regions";
import type { ScanEntry } from "./scan-context";

/** A top-bar button the way the menu toggles are written. */
function toggle(attrs: Record<string, string>): ScanEntry {
  const el = document.createElement("button");
  el.setAttribute("aria-expanded", "false");
  el.setAttribute("aria-controls", "panel");
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.textContent = "Raj";
  return { el, group: "top" } as unknown as ScanEntry;
}

describe("labelOf", () => {
  it("names the profile menu's toggle 'Menu', not the person", () => {
    expect(labelOf(toggle({ "aria-label": "Raj, 2 suggested notes" }))).toBe("Menu");
    expect(labelOf(toggle({}))).toBe("Menu");
  });

  it("keeps the More button's own name, with or without a note, which the heuristic must not rename", () => {
    // The pattern was written with a literal backspace where \b belonged, so "More" never matched it.
    expect(labelOf(toggle({ "aria-label": "More" }))).toBe("More");
    expect(labelOf(toggle({ "aria-label": "More, sharing on their phone" }))).toBe("More, sharing on their phone");
  });

  it("does not treat a name that merely starts with the letters as More", () => {
    expect(labelOf(toggle({ "aria-label": "Moreno, 1 suggested note" }))).toBe("Menu");
  });

  it("prefers data-scan-label", () => {
    expect(labelOf(toggle({ "data-scan-label": "Menu", "aria-label": "Raj" }))).toBe("Menu");
  });

  it("has no control characters in its source", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/harness/input/regions.ts", "utf8")).not.toMatch(/[\x00-\x08\x0b\x0c\x0e-\x1f]/);
  });
});

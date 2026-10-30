// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { listSkills, loadSkill } from "./index";

const dir = fileURLToPath(new URL(".", import.meta.url));

describe("skills", () => {
  it("lists the seven core skills with a description each", () => {
    expect(listSkills().map((s) => s.name)).toEqual([
      "ask-for-time",
      "doctor-appointment",
      "emergency",
      "explain-fatigue",
      "government-form",
      "pharmacy-refill",
      "physio-appointment",
    ]);
    for (const s of listSkills()) expect(s.description.length).toBeGreaterThan(10);
  });

  it("keeps every skill to 60 lines", () => {
    for (const f of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
      expect(readFileSync(`${dir}${f}`, "utf8").split("\n").length, f).toBeLessThanOrEqual(60);
    }
  });

  it("loads a skill's procedure without its front matter", () => {
    const text = loadSkill("physio-appointment")!;
    expect(text.startsWith("# Physio appointment")).toBe(true);
    expect(text).not.toContain("description:");
  });

  it("returns null for anything that isn't a skill", () => {
    for (const name of ["nope", "../index", "physio-appointment.md", "", "PHYSIO-APPOINTMENT"]) expect(loadSkill(name)).toBeNull();
  });
});

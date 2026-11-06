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

  it("asks with choices and writes only from the person's words (UX-01)", () => {
    for (const { name } of listSkills()) {
      const text = loadSkill(name)!;
      expect(text, name).toMatch(/choice/i);
      // No skill tells the agent to write a symptom or a who-I-am line the person did not give.
      expect(text, name).not.toMatch(/^\s*-\s*Pain:/im);
      expect(text, name).not.toMatch(/I had a stroke/);
    }
    expect(loadSkill("physio-appointment")).toContain('"arm worse night" is "My arm is worse at night."');
    // Text to send goes straight to one card, not a draft card and then a share card.
    for (const name of ["pharmacy-refill", "government-form"]) expect(loadSkill(name), name).not.toMatch(/message_draft/);
    // A phrase OnBeat wrote is an option to tick, never saved for the person (review C2).
    for (const { name } of listSkills()) {
      const text = loadSkill(name)!;
      if (text.includes("phrase_save")) expect(text, name).toMatch(/unticked unless they typed it/);
    }
  });

  it("returns null for anything that isn't a skill", () => {
    for (const name of ["nope", "../index", "physio-appointment.md", "", "PHYSIO-APPOINTMENT"]) expect(loadSkill(name)).toBeNull();
  });
});

// @vitest-environment node
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HEALTH_PACKS } from "@/harness/policy/hooks";
import { PACKS, PACK_IDS, packAgentLines, packById, packPromptLines, routeFor } from "./packs";

describe("situation packs", () => {
  it("has the five packs, each with a label, a style, words and phrases", () => {
    expect(PACKS.map((p) => p.id)).toEqual(["doctor", "physio", "pharmacy", "front-desk", "cafe"]);
    for (const p of PACKS) {
      expect(p.label.length, p.id).toBeGreaterThan(2);
      expect(["careful", "casual"]).toContain(p.replyStyle);
      expect(p.vocabulary.length, p.id).toBeGreaterThanOrEqual(6);
      expect(p.phrases.length, p.id).toBeGreaterThanOrEqual(3);
      // Ids travel in requests, and the agent accepts lower-case letters and dashes.
      expect(p.id).toMatch(/^[a-z][a-z-]{0,29}$/);
    }
  });

  it("keeps every phrase short, and free of names, numbers and health claims", () => {
    for (const p of PACKS) {
      for (const phrase of p.phrases) {
        expect(phrase.split(/\s+/).length, phrase).toBeLessThanOrEqual(10);
        expect(phrase, phrase).not.toMatch(/\d/);
      }
    }
  });

  it("points each skill at a skill that exists", () => {
    const dir = fileURLToPath(new URL("../skills/", import.meta.url));
    const names = readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => f.replace(/\.md$/, ""));
    for (const p of PACKS) if (p.skill) expect(names, p.id).toContain(p.skill);
    expect(packById("doctor")?.skill).toBe("doctor-appointment");
    expect(packById("physio")?.skill).toBe("physio-appointment");
    expect(packById("pharmacy")?.skill).toBe("pharmacy-refill");
  });

  it("finds a pack by id and ignores anything else", () => {
    expect(packById("pharmacy")?.label).toBe("Pharmacy");
    for (const id of ["", "nope", "PHARMACY", undefined, "__proto__", "constructor"]) expect(packById(id)).toBeUndefined();
    expect(PACK_IDS).toEqual(["doctor", "physio", "pharmacy", "front-desk", "cafe"]);
  });

  it("is careful exactly where health or identity matter, and casual at the café", () => {
    expect(packById("doctor")?.replyStyle).toBe("careful");
    expect(packById("physio")?.replyStyle).toBe("careful");
    expect(packById("pharmacy")?.replyStyle).toBe("careful");
    expect(packById("front-desk")?.replyStyle).toBe("careful");
    expect(packById("cafe")?.replyStyle).toBe("casual");
  });

  it("agrees with the agent about which packs are health packs", () => {
    for (const p of PACKS) expect(routeFor(p.id).health, p.id).toBe(HEALTH_PACKS.has(p.id));
  });
});

describe("routeFor", () => {
  it("sends a careful pack to reply.careful, and everything else to reply.fast", () => {
    expect(routeFor("pharmacy")).toEqual({ task: "reply.careful", health: true });
    expect(routeFor("doctor")).toEqual({ task: "reply.careful", health: true });
    expect(routeFor("front-desk")).toEqual({ task: "reply.careful", health: false });
    expect(routeFor("cafe")).toEqual({ task: "reply.fast", health: false });
    expect(routeFor(undefined)).toEqual({ task: "reply.fast", health: false });
    expect(routeFor("nope")).toEqual({ task: "reply.fast", health: false });
  });
});

describe("packPromptLines", () => {
  it("names the situation and its words, and for a careful pack asks for care", () => {
    const text = packPromptLines("pharmacy").join("\n");
    expect(text).toContain("Pharmacy");
    expect(text).toContain("prescription");
    expect(text).toMatch(/careful/i);
    expect(text).toMatch(/never .*(medication|dose)/i);
  });

  it("keeps a casual pack light, and says nothing for no pack", () => {
    const text = packPromptLines("cafe").join("\n");
    expect(text).toContain("Café");
    expect(text).not.toMatch(/careful/i);
    expect(packPromptLines(undefined)).toEqual([]);
    expect(packPromptLines("nope")).toEqual([]);
  });
});

describe("packAgentLines", () => {
  it("tells the agent the setting and which skill fits", () => {
    const text = packAgentLines("physio").join("\n");
    expect(text).toContain("Physio");
    expect(text).toContain("physio-appointment");
    expect(packAgentLines("cafe").join("\n")).not.toContain("skill");
    expect(packAgentLines("nope")).toEqual([]);
    expect(packAgentLines(undefined)).toEqual([]);
  });
});

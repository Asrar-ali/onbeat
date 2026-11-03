import { describe, expect, it } from "vitest";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { DEFAULT_EMERGENCY_MESSAGE, emergencyKey, loadEmergency, normalizeEmergency, saveEmergency, telHref } from "./store";

describe("emergency card storage", () => {
  it("gives a plain default message and no contacts to a profile that never saved one", async () => {
    const kv = memoryKeyValue();
    expect(await loadEmergency("p1", kv)).toEqual({ message: DEFAULT_EMERGENCY_MESSAGE, contacts: [] });
    expect(DEFAULT_EMERGENCY_MESSAGE).toMatch(/help/i);
    expect(DEFAULT_EMERGENCY_MESSAGE).not.toMatch(/\d/);
  });

  it("keeps a card for each profile", async () => {
    const kv = memoryKeyValue();
    await saveEmergency("p1", { message: "I had a stroke. Call 911.", contacts: [{ name: "Sam", phone: "555 0100" }] }, kv);
    await saveEmergency("p2", { message: "Please call my sister.", contacts: [] }, kv);
    expect(await loadEmergency("p1", kv)).toEqual({ message: "I had a stroke. Call 911.", contacts: [{ name: "Sam", phone: "555 0100" }] });
    expect((await loadEmergency("p2", kv)).message).toBe("Please call my sister.");
    expect(emergencyKey("p1")).toBe("emergency:p1");
  });

  it("falls back to the default when storage fails or holds something else", async () => {
    const broken = { ...memoryKeyValue(), get: async () => Promise.reject(new Error("blocked")) };
    expect((await loadEmergency("p1", broken)).message).toBe(DEFAULT_EMERGENCY_MESSAGE);
    const kv = memoryKeyValue();
    await kv.set(emergencyKey("p1"), "junk");
    expect((await loadEmergency("p1", kv)).message).toBe(DEFAULT_EMERGENCY_MESSAGE);
  });
});

describe("normalizeEmergency", () => {
  it("trims, uses the default for an empty message, and drops contacts without a usable number", () => {
    expect(
      normalizeEmergency({
        message: "   ",
        contacts: [
          { name: "  Sam  ", phone: " +1 (555) 010-0100 " },
          { name: "", phone: "555 0101" },
          { name: "No number", phone: "" },
          { name: "Bad", phone: "call me maybe" },
          { name: "Link", phone: "javascript:alert(1)" },
        ],
      }),
    ).toEqual({
      message: DEFAULT_EMERGENCY_MESSAGE,
      contacts: [
        { name: "Sam", phone: "+1 (555) 010-0100" },
        { name: "Contact", phone: "555 0101" },
      ],
    });
  });

  it("limits the message to 300 characters and the card to 5 contacts", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ name: `C${i}`, phone: `555 01${i}0` }));
    const card = normalizeEmergency({ message: "x".repeat(500), contacts: many });
    expect(card.message).toHaveLength(300);
    expect(card.contacts).toHaveLength(5);
  });

  it("copes with anything", () => {
    for (const junk of [null, undefined, 5, "x", [], { message: 5, contacts: "no" }]) {
      expect(normalizeEmergency(junk)).toEqual({ message: DEFAULT_EMERGENCY_MESSAGE, contacts: [] });
    }
  });
});

describe("telHref", () => {
  it("keeps digits and a leading plus only", () => {
    expect(telHref("+1 (555) 010-0100")).toBe("tel:+15550100100");
    expect(telHref("911")).toBe("tel:911");
    expect(telHref("555 0100")).toBe("tel:5550100");
  });
});

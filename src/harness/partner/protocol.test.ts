import { describe, expect, it } from "vitest";
import { keyFromHash, nameFromHash, partnerLink } from "./protocol";

const room = { code: "ABC234", partnerKey: "k e/y" };

describe("partnerLink", () => {
  it("keeps the key and the sharer's name in the fragment, so no server sees either", () => {
    const link = partnerLink("https://onbeat.example/", room, "Raj O'Neil");
    expect(link.startsWith("https://onbeat.example/p/ABC234#")).toBe(true);
    expect(link).not.toContain("?");
    const hash = new URL(link).hash;
    expect(keyFromHash(hash)).toBe("k e/y");
    expect(nameFromHash(hash)).toBe("Raj O'Neil");
  });

  it("has no name part without a name, and cleans one that has control characters or is too long", () => {
    expect(partnerLink("https://x.test", room)).toBe("https://x.test/p/ABC234#k=k%20e%2Fy");
    expect(partnerLink("https://x.test", room, "  ")).not.toContain("&n=");
    expect(nameFromHash(new URL(partnerLink("https://x.test", room, "Ra\nj")).hash)).toBe("Ra j");
    expect(nameFromHash(new URL(partnerLink("https://x.test", room, "x".repeat(90))).hash)).toHaveLength(40);
    expect(nameFromHash("")).toBe("");
  });
});

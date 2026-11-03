import { describe, expect, it } from "vitest";
import { emergencyNumber } from "./numbers";

describe("emergencyNumber", () => {
  it("gives the number for the device's region", () => {
    expect(emergencyNumber("en-CA")).toBe("911");
    expect(emergencyNumber("fr-CA")).toBe("911");
    expect(emergencyNumber("en-US")).toBe("911");
    expect(emergencyNumber("en-GB")).toBe("999");
    expect(emergencyNumber("en-AU")).toBe("000");
    expect(emergencyNumber("en-IN")).toBe("112");
  });

  it("gives 112 for the EU", () => {
    for (const locale of ["de-DE", "fr-FR", "es-ES", "it-IT", "nl-NL", "sv-SE"]) expect(emergencyNumber(locale)).toBe("112");
  });

  it("gives 112 when the region is unknown or missing", () => {
    for (const locale of ["", "en", "xx-ZZ", "not a locale", "ja-JP"]) expect(emergencyNumber(locale)).toBe("112");
  });

  it("reads the region from longer tags and from underscores, in any case", () => {
    expect(emergencyNumber("zh-Hans-CA")).toBe("911");
    expect(emergencyNumber("en_GB")).toBe("999");
    expect(emergencyNumber("EN-au")).toBe("000");
    expect(emergencyNumber("en-GB-u-ca-gregory")).toBe("999");
  });
});

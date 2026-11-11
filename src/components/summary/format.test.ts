import { describe, expect, it } from "vitest";
import { durationText, replyText } from "./format";

describe("summary wording", () => {
  it("says a length of time in plain words", () => {
    expect(durationText(0)).toBe("Under 1 minute");
    expect(durationText(60_000)).toBe("1 minute");
    expect(durationText(12 * 60_000)).toBe("12 minutes");
    expect(durationText(65 * 60_000)).toBe("1 hour 5 minutes");
    expect(durationText(120 * 60_000)).toBe("2 hours");
  });
  it("says when a time was not measured", () => {
    expect(replyText(null)).toBe("Not measured");
    expect(replyText(4000)).toBe("4.0 seconds");
  });
});

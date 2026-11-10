import { describe, expect, it } from "vitest";
import { dayInWords, localNowText, parseLocal, whenInWords } from "./local-time";

describe("local time", () => {
  it("reads a real local date and time, and nothing else", () => {
    expect(parseLocal("2026-11-03T14:30")?.toISOString()).toBe("2026-11-03T14:30:00.000Z");
    for (const bad of ["2026-02-30T10:00", "2026-11-03T25:00", "2026-11-03T10:60", "2026-11-03", "tomorrow", "2026-11-03T10:00:00Z", ""]) expect(parseLocal(bad), bad).toBeNull();
    // A leap day is real only in a leap year.
    expect(parseLocal("2028-02-29T10:00")).not.toBeNull();
    expect(parseLocal("2027-02-29T10:00")).toBeNull();
  });

  it("writes the device's own clock without a time zone", () => {
    expect(localNowText(new Date(2026, 9, 30, 9, 5))).toBe("2026-10-30T09:05");
    expect(localNowText(new Date(2026, 0, 2, 23, 59))).toBe("2026-01-02T23:59");
    expect(parseLocal(localNowText())).not.toBeNull();
  });

  it("says the day and time in words", () => {
    const d = parseLocal("2026-11-03T14:30")!;
    expect(whenInWords(d)).toBe("Tuesday, 3 November 2026 at 2:30 pm");
    expect(dayInWords(d)).toBe("Tuesday, 3 November 2026");
    expect(whenInWords(parseLocal("2026-11-03T00:05")!)).toBe("Tuesday, 3 November 2026 at 12:05 am");
    expect(whenInWords(parseLocal("2026-11-03T12:00")!)).toBe("Tuesday, 3 November 2026 at 12:00 pm");
  });
});

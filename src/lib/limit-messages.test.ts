import { describe, expect, it } from "vitest";
import { LIMIT_MESSAGES, refusalOf } from "./limit-messages";

const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("refusalOf", () => {
  it("tells the day's cap, the minute's limit and a switched-off route apart", async () => {
    expect(await refusalOf(res(429, { error: "daily_cap" }))).toBe("daily_cap");
    expect(await refusalOf(res(429, { error: "rate_limited" }))).toBe("rate_limited");
    expect(await refusalOf(res(429, {}))).toBe("rate_limited");
    expect(await refusalOf(res(503, { error: "paused" }))).toBe("paused");
  });

  it("is null for anything else, and leaves the body readable", async () => {
    expect(await refusalOf(res(503, { error: "unavailable" }))).toBeNull();
    expect(await refusalOf(res(200, {}))).toBeNull();
    const r = res(429, { error: "daily_cap" });
    await refusalOf(r);
    expect(await r.json()).toEqual({ error: "daily_cap" });
  });

  it("has a day message that says tomorrow and not a minute", () => {
    expect(LIMIT_MESSAGES.daily_cap).toMatch(/tomorrow/);
    expect(LIMIT_MESSAGES.daily_cap).not.toMatch(/minute/);
  });
});

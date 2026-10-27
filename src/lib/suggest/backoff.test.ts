import { describe, expect, it } from "vitest";
import { isOutage, ReplyBackoff } from "./backoff";
import { SuggestSkippedError, SuggestUnavailableError } from "./client";

describe("ReplyBackoff", () => {
  it("is offline after 2 failures in a row, then waits 5, 10, 20, 40 and at most 60 s", () => {
    const b = new ReplyBackoff();
    expect(b.failed()).toBeNull();
    expect(b.state).toBe("ok");
    expect([b.failed(), b.failed(), b.failed(), b.failed(), b.failed(), b.failed()]).toEqual([5_000, 10_000, 20_000, 40_000, 60_000, 60_000]);
    expect(b.state).toBe("offline");
  });

  it("is offline after one failure while the browser is offline", () => {
    const b = new ReplyBackoff();
    expect(b.failed(true)).toBe(5_000);
    expect(b.state).toBe("offline");
  });

  it("starts over after one success", () => {
    const b = new ReplyBackoff();
    b.failed();
    b.failed();
    b.failed();
    b.succeeded();
    expect(b.state).toBe("ok");
    expect(b.failed()).toBeNull();
    expect(b.failed()).toBe(5_000);
  });
});

describe("isOutage", () => {
  it("counts no answer, server errors, rate limits and a missing session", () => {
    for (const status of [undefined, 500, 503, 429, 401]) expect(isOutage(new SuggestUnavailableError("x", status)), String(status)).toBe(true);
  });
  it("doesn't count a refused request, a skip or another error", () => {
    for (const status of [400, 403, 413]) expect(isOutage(new SuggestUnavailableError("x", status)), String(status)).toBe(false);
    expect(isOutage(new SuggestSkippedError(1000))).toBe(false);
    expect(isOutage(new Error("boom"))).toBe(false);
  });
});

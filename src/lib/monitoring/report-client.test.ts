import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reportError, resetReports } from "./report-client";

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetReports();
  fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const sentBody = (i = 0) => JSON.parse((fetchMock.mock.calls[i] as unknown as [string, RequestInit])[1].body as string);

describe("reportError", () => {
  it("posts name, scrubbed message, file:line frames, route and version to /api/report", () => {
    const error = new TypeError('Cannot read "I miss my daughter" of 1235850');
    error.stack = "TypeError: x\n    at Reply (https://onbeat.test/_next/static/chunks/app.js:10:20)";
    reportError(error, "/p/ABC234");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/report");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(sentBody()).toEqual({ name: "TypeError", message: "Cannot read [text] of [n]", stack: ["/_next/static/chunks/app.js:10"], route: "/p/[code]", appVersion: expect.any(String) });
  });

  it("uses the page's path when no route is given", () => {
    reportError(new Error("x"));
    expect(sentBody().route).toBe("/");
  });

  it("sends something that is not an Error as a bare message, scrubbed", () => {
    reportError("failed for a@b.co");
    expect(sentBody()).toMatchObject({ name: "Error", message: "failed for [email]" });
  });

  it("sends one report for the same error and five at most a page", () => {
    const same = new Error("same");
    reportError(same);
    reportError(same);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 10; i++) reportError(new Error(`different ${"x".repeat(i + 1)}`));
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it("does not report browser noise", () => {
    expect(reportError(new Error("ResizeObserver loop completed with undelivered notifications."))).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("ignores a failed send", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    expect(() => reportError(new Error("x"))).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
  });
});

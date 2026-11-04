// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { forwardToSentry, parseDsn, sentryEnvelope } from "./sentry";
import type { ErrorReport } from "./scrub";

const DSN = "https://pubkey123@o99.ingest.sentry.io/4501";
const report: ErrorReport = { name: "TypeError", message: "Cannot read [text] of undefined", stack: ["/_next/a.js:10", "/_next/b.js:20"], route: "/", appVersion: "0.1.0+abc1234" };

describe("parseDsn", () => {
  it("reads the key, host and project from an https DSN", () => {
    expect(parseDsn(DSN)).toEqual({ key: "pubkey123", endpoint: "https://o99.ingest.sentry.io/api/4501/envelope/" });
    // The old form's secret half is ignored, never sent.
    expect(parseDsn("https://pub:oldsecret@sentry.example.com/7")).toEqual({ key: "pub", endpoint: "https://sentry.example.com/api/7/envelope/" });
  });

  it("refuses anything that is not a DSN, and plain http", () => {
    for (const bad of ["", "nonsense", "http://pub@host/1", "https://host/1", "https://pub@host/", "https://pub@host/notanumber", undefined]) expect(parseDsn(bad), String(bad)).toBeNull();
  });
});

describe("sentryEnvelope", () => {
  it("is three JSON lines holding only the scrubbed report", () => {
    const { body, headers } = sentryEnvelope(report, parseDsn(DSN)!, { now: () => new Date("2026-11-02T12:00:00Z"), id: () => "a".repeat(32) });
    expect(headers["x-sentry-auth"]).toBe("Sentry sentry_version=7, sentry_key=pubkey123, sentry_client=onbeat-report/1");
    expect(headers["content-type"]).toBe("application/x-sentry-envelope");
    const [envelope, item, event] = body.trim().split("\n").map((l) => JSON.parse(l));
    expect(envelope).toEqual({ event_id: "a".repeat(32), sent_at: "2026-11-02T12:00:00.000Z" });
    expect(item).toEqual({ type: "event" });
    expect(event).toEqual({
      event_id: "a".repeat(32),
      timestamp: 1_793_620_800,
      platform: "javascript",
      level: "error",
      release: "0.1.0+abc1234",
      tags: { route: "/" },
      // Sentry lists the oldest frame first.
      exception: { values: [{ type: "TypeError", value: "Cannot read [text] of undefined", stacktrace: { frames: [{ filename: "/_next/b.js", lineno: 20 }, { filename: "/_next/a.js", lineno: 10 }] } }] },
    });
  });
});

describe("forwardToSentry", () => {
  it("does nothing without a DSN or with a bad one", async () => {
    const fetchImpl = vi.fn();
    await forwardToSentry(report, {}, fetchImpl as unknown as typeof fetch);
    await forwardToSentry(report, { SENTRY_DSN: "nonsense" }, fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("posts the envelope to the project's endpoint", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    await forwardToSentry(report, { SENTRY_DSN: DSN }, fetchImpl as unknown as typeof fetch);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://o99.ingest.sentry.io/api/4501/envelope/");
    expect(init.method).toBe("POST");
    expect(String(init.body)).toContain("Cannot read [text] of undefined");
  });

  it("never throws, whatever Sentry does", async () => {
    await expect(forwardToSentry(report, { SENTRY_DSN: DSN }, (async () => { throw new Error("down"); }) as unknown as typeof fetch)).resolves.toBeUndefined();
    await expect(forwardToSentry(report, { SENTRY_DSN: DSN }, (async () => new Response("no", { status: 500 })) as unknown as typeof fetch)).resolves.toBeUndefined();
  });
});

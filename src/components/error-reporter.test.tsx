import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetReports } from "@/lib/monitoring/report-client";
import { ErrorReporter } from "./error-reporter";

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetReports();
  fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const body = (i = 0) => JSON.parse((fetchMock.mock.calls[i] as unknown as [string, RequestInit])[1].body as string);

describe("ErrorReporter", () => {
  it("reports an error thrown outside React, scrubbed", () => {
    render(<ErrorReporter />);
    window.dispatchEvent(new ErrorEvent("error", { error: new RangeError('Bad "private words" 98765'), message: "x" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(body()).toMatchObject({ name: "RangeError", message: "Bad [text] [n]" });
  });

  it("reports a promise nothing caught", () => {
    render(<ErrorReporter />);
    const event = new Event("unhandledrejection") as Event & { reason: unknown };
    event.reason = new TypeError("failed to fetch");
    window.dispatchEvent(event);
    expect(body()).toMatchObject({ name: "TypeError", message: "failed to fetch" });
  });

  it("stops listening when it goes away", () => {
    const { unmount } = render(<ErrorReporter />);
    unmount();
    // With no listener left jsdom would report the error to the test run itself.
    const quiet = (e: Event) => e.preventDefault();
    window.addEventListener("error", quiet);
    window.dispatchEvent(new ErrorEvent("error", { error: new Error("late"), cancelable: true }));
    window.removeEventListener("error", quiet);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

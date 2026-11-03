import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetReports } from "@/lib/monitoring/report-client";
import { ErrorBoundary, isLoadFailure } from "./error-boundary";

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetReports();
  failing.on = true;
  fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  // React logs a caught render error; the tests check what the person sees instead.
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const failing = { on: true };

/** A reply component that throws with the person's words in the message. */
function Reply({ text }: { text: string }) {
  if (failing.on) throw new TypeError(`Cannot show "${text}" for 5551234567`);
  return <p>Reply: {text}</p>;
}

describe("ErrorBoundary", () => {
  it("shows 'Something went wrong. Your conversation is safe.' with a Try again button, and reports the name and a scrubbed message", async () => {
    render(
      <ErrorBoundary>
        <Reply text="I want to see my daughter" />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong. Your conversation is safe.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/report");
    const body = JSON.parse(init.body as string);
    expect(body.name).toBe("TypeError");
    expect(body.message).toBe("Cannot show [text] for [n]");
    expect(JSON.stringify(body)).not.toContain("daughter");
    expect(JSON.stringify(body)).not.toContain("5551234567");
  });

  it("puts focus on Try again, since the screen it was on is gone", async () => {
    render(
      <ErrorBoundary>
        <Reply text="x" />
      </ErrorBoundary>,
    );
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus());
  });

  it("Try again shows the children again", async () => {
    render(
      <ErrorBoundary>
        <Reply text="hello" />
      </ErrorBoundary>,
    );
    failing.on = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("Reply: hello")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the message again if the same thing breaks again", async () => {
    render(
      <ErrorBoundary>
        <Reply text="hello" />
      </ErrorBoundary>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong. Your conversation is safe.");
  });

  it("keeps what is outside it: only its own part is replaced, and the rest keeps its state", async () => {
    function Page() {
      const [n, setN] = useState(0);
      return (
        <>
          <button type="button" onClick={() => setN(n + 1)}>
            Count {n}
          </button>
          <ErrorBoundary>
            <Reply text="x" />
          </ErrorBoundary>
        </>
      );
    }
    render(<Page />);
    await userEvent.click(screen.getByRole("button", { name: "Count 0" }));
    await userEvent.click(screen.getByRole("button", { name: "Count 1" }));
    expect(screen.getByRole("button", { name: "Count 2" })).toBeVisible();
    expect(screen.getByRole("alert")).toBeVisible();
  });

  it("does not remount children that did not fail", () => {
    let mounts = 0;
    function Probe() {
      useState(() => ++mounts);
      return <p>fine</p>;
    }
    const { rerender } = render(
      <ErrorBoundary>
        <Probe />
      </ErrorBoundary>,
    );
    rerender(
      <ErrorBoundary>
        <Probe />
      </ErrorBoundary>,
    );
    expect(mounts).toBe(1);
  });

  it("reloads the page for Try again when a screen's code could not be fetched, since drawing again would get the same failure", async () => {
    const reload = vi.fn();
    function Lazy(): never {
      const error = new Error("Failed to load chunk /_next/static/chunks/ask.js from module [project]/src/components/ask/agent-host.tsx");
      error.name = "ChunkLoadError";
      throw error;
    }
    render(
      <ErrorBoundary reload={reload}>
        <Lazy />
      </ErrorBoundary>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reload).toHaveBeenCalledTimes(1);
    // Still the card: nothing was drawn again in place.
    expect(screen.getByRole("alert")).toBeVisible();
  });

  it("recognises the ways a browser says a dynamic import failed, and nothing else", () => {
    for (const message of ["Failed to fetch dynamically imported module: https://x/a.js", "Importing a module script failed.", "Loading chunk 12 failed."]) expect(isLoadFailure(new Error(message)), message).toBe(true);
    expect(isLoadFailure(Object.assign(new Error("x"), { name: "ChunkLoadError" }))).toBe(true);
    for (const other of [new TypeError("Cannot read x"), "text", null, undefined]) expect(isLoadFailure(other)).toBe(false);
  });

  it("draws again in place, without reloading, for an ordinary error", async () => {
    const reload = vi.fn();
    render(
      <ErrorBoundary reload={reload}>
        <Reply text="hello" />
      </ErrorBoundary>,
    );
    failing.on = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reload).not.toHaveBeenCalled();
    expect(screen.getByText("Reply: hello")).toBeVisible();
  });

  it("can offer a way out, for a screen that is opened from another", async () => {
    const onLeave = vi.fn();
    render(
      <ErrorBoundary leave={{ label: "Back to your conversation", onLeave }}>
        <Reply text="x" />
      </ErrorBoundary>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Back to your conversation" }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it("offers no way out unless asked", () => {
    render(
      <ErrorBoundary>
        <Reply text="x" />
      </ErrorBoundary>,
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});

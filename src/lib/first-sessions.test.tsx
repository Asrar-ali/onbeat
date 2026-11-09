import { cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EmergencyButton } from "@/components/emergency-card";
import { countThisSession, peekSessions, useFirstSessions } from "./first-sessions";

const card = { message: "I had a stroke. Please call 911.", contacts: [] };
const stored = () => localStorage.getItem("onbeat:sessions");

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("counting sessions", () => {
  it("peeks without writing, and counts once per session however often the page is reloaded", () => {
    localStorage.setItem("onbeat:sessions", "2");
    expect(peekSessions()).toBe(3);
    expect(peekSessions()).toBe(3);
    expect(stored()).toBe("2");
    expect(countThisSession()).toBe(3);
    expect(stored()).toBe("3");
    // A reload in the same tab: the session was counted already.
    expect(countThisSession()).toBe(3);
    expect(peekSessions()).toBe(3);
    expect(stored()).toBe("3");
  });

  it("is 0 when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(peekSessions()).toBe(0);
    expect(countThisSession()).toBe(0);
    expect(renderHook(() => useFirstSessions(3)).result.current).toBe(false);
  });

  it("reads without writing during render, and writes once, after it", () => {
    const set = vi.spyOn(Storage.prototype, "setItem");
    const { result, rerender } = renderHook(() => useFirstSessions(3));
    expect(result.current).toBe(true);
    rerender();
    rerender();
    // Counted once (the count and the session's mark), not once per render.
    expect(set.mock.calls.filter(([k]) => k === "onbeat:sessions")).toHaveLength(1);
    expect(stored()).toBe("1");
  });
});

describe("the Emergency button's word", () => {
  for (const [sessionsBefore, shows] of [
    [0, true],
    [1, true],
    [2, true],
    [3, false],
  ] as const) {
    it(`${shows ? "shows" : "does not show"} the word in session ${sessionsBefore + 1}, and is named Emergency either way`, () => {
      localStorage.setItem("onbeat:sessions", String(sessionsBefore));
      render(<EmergencyButton card={card} locale="en-CA" labelled />);
      const button = screen.getByRole("button", { name: "Emergency" });
      const word = screen.getByText("Emergency", { selector: "span" });
      // Hidden from sight (read out only) once the word steps aside; "max-[24rem]:sr-only" is a narrow-screen variant, not this.
      expect(word.className.split(" ").includes("sr-only")).toBe(!shows);
      expect(button.className.split(" ").includes("size-12")).toBe(!shows);
      expect(button.className.split(" ").includes("px-4")).toBe(shows);
    });
  }

  it("is the siren alone when the button is not labelled (the gutter's), and still counts nothing twice", () => {
    render(
      <>
        <EmergencyButton card={card} locale="en-CA" labelled />
        <EmergencyButton card={card} locale="en-CA" />
      </>,
    );
    expect(stored()).toBe("1");
    expect(screen.getAllByRole("button", { name: "Emergency" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Emergency" })[1].className.split(" ")).toContain("size-12");
  });
});

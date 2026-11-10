import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importedNotice, Notice } from "./notice-banner";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("Notice autoHideMs", () => {
  it("dismisses itself after the wait, once", () => {
    const onDismiss = vi.fn();
    render(<Notice text="Profiles and notes won't be saved in this window." onDismiss={onDismiss} autoHideMs={8000} />);
    act(() => vi.advanceTimersByTime(7999));
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("stays when no wait is given or there is nothing to dismiss it with", () => {
    const onDismiss = vi.fn();
    render(<Notice text="a" onDismiss={onDismiss} />);
    render(<Notice text="b" autoHideMs={10} />);
    act(() => vi.advanceTimersByTime(60_000));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it("does not fire after it is gone", () => {
    const onDismiss = vi.fn();
    const { unmount } = render(<Notice text="a" onDismiss={onDismiss} autoHideMs={100} />);
    unmount();
    act(() => vi.advanceTimersByTime(1000));
    expect(onDismiss).not.toHaveBeenCalled();
  });
});

describe("importedNotice", () => {
  it("names the profile that was restored", () => {
    expect(importedNotice("Raj")).toBe("Imported Raj's profile.");
  });
});

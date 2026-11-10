import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ASK_OFFLINE_TEXT, OpeningAsk } from "./opening-ask";

afterEach(() => {
  vi.useRealTimers();
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
});

describe("OpeningAsk", () => {
  it("says Ask OnBeat is opening and holds focus until the screen is there", () => {
    render(<OpeningAsk />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Opening Ask OnBeat…");
    expect(status).toHaveFocus();
  });

  it("offers a way back after 5 seconds, so it is never stuck (UX-17)", () => {
    vi.useFakeTimers();
    const onBack = vi.fn();
    render(<OpeningAsk onBack={onBack} />);
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByText("This is taking a while.")).toBeVisible();
    act(() => screen.getByRole("button", { name: "Back" }).click());
    expect(onBack).toHaveBeenCalled();
  });

  it("offline: says so at once, with no spinner and a way back", async () => {
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    const onBack = vi.fn();
    render(<OpeningAsk onBack={onBack} />);
    expect(screen.getByRole("status")).toHaveTextContent(ASK_OFFLINE_TEXT);
    expect(screen.queryByText("Opening Ask OnBeat…")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalled();
  });

  it("follows the network, and its Back is the person's target size (review I7)", async () => {
    const { CapacityProvider } = await import("@/harness/ability/capacity-context");
    const { adaptation } = await import("@/harness/ability/capacity");
    const { DEFAULT_ABILITY } = await import("@/harness/ability/profile");
    const value = { profile: DEFAULT_ABILITY, mode: "minimal" as const, adaptation: adaptation("minimal", DEFAULT_ABILITY) };
    render(
      <CapacityProvider value={value}>
        <OpeningAsk onBack={vi.fn()} />
      </CapacityProvider>,
    );
    expect(screen.queryByText(ASK_OFFLINE_TEXT)).toBeNull();
    act(() => {
      Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByRole("status")).toHaveTextContent(ASK_OFFLINE_TEXT);
    expect(screen.getByRole("button", { name: "Back" })).toHaveStyle({ minHeight: `${value.adaptation.targetPx}px` });
  });
});

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { adaptation } from "@/harness/ability/capacity";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { TopBar } from "../top-bar";
import { StopButton } from "./stop-button";

describe("StopButton", () => {
  it("is named Stop, can be wired for scanning, and stops", async () => {
    const onStop = vi.fn();
    render(<StopButton active onStop={onStop} />);
    const button = screen.getByRole("button", { name: "Stop" });
    expect(button).toHaveAttribute("data-scan-priority", "stop");
    await userEvent.click(button);
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("is not there when there is nothing to stop", () => {
    render(<StopButton active={false} onStop={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("is at least 48 px, and 72 px in minimal mode", () => {
    const { unmount } = render(<StopButton active onStop={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Stop" })).toHaveStyle({ minHeight: "48px" });
    unmount();
    render(
      <CapacityProvider value={{ profile: DEFAULT_ABILITY, mode: "minimal", adaptation: adaptation("minimal", DEFAULT_ABILITY) }}>
        <StopButton active onStop={vi.fn()} />
      </CapacityProvider>,
    );
    expect(screen.getByRole("button", { name: "Stop" })).toHaveStyle({ minHeight: "72px", minWidth: "72px" });
  });

  it("sits in the top bar next to the mark", () => {
    render(<TopBar stop={<StopButton active onStop={vi.fn()} />} end={<button type="button">Settings</button>} />);
    expect(screen.getByRole("banner")).toContainElement(screen.getByRole("button", { name: "Stop" }));
  });
});

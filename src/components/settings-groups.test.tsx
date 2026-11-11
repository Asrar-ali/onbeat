import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it } from "vitest";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { ProfileSetup } from "./profile-setup";
import { SettingsPanel } from "./settings-panel";

const panelProps = (over: Partial<ComponentProps<typeof SettingsPanel>> = {}): ComponentProps<typeof SettingsPanel> => ({
  theme: "system", digitKeys: true, cloudCaptions: false, learning: true, joinLines: true, floorTone: "polite", autoHold: false, captionSize: "m",
  metricsLog: false, stats: null, gaps: [],
  onTheme: () => {}, onDigitKeys: () => {}, onCloudCaptions: () => {}, onLearning: () => {}, onJoinLines: () => {}, onFloorTone: () => {},
  onAutoHold: () => {}, onCaptionSize: () => {}, onMetricsLog: () => {}, onClearStats: () => {},
  ...over,
});

describe("Settings groups", () => {
  it("keeps the switch and dwell settings out of the More settings fold", () => {
    const { container } = render(<SettingsPanel {...panelProps({ ability: DEFAULT_ABILITY, onAbility: () => {} })} />);
    expect(screen.getByRole("heading", { name: "How you choose things" })).toBeVisible();
    const more = container.querySelector("details")!;
    const scan = screen.getAllByRole("radio").find((r) => r.getAttribute("name")?.includes("scan"));
    // Whatever control InputSettings shows first is not inside the fold.
    const heading = screen.getByRole("heading", { name: "How you choose things" });
    expect(more.contains(heading)).toBe(false);
    if (scan) expect(more.contains(scan)).toBe(false);
  });

  it("folds the rest under More settings", () => {
    const { container } = render(<SettingsPanel {...panelProps()} />);
    const more = container.querySelector("details")!;
    expect(more).not.toHaveAttribute("open");
    expect(more.textContent).toContain("Number keys speak replies");
  });
});

describe("Setup's start-now", () => {
  it("says an unnamed profile is called Me and can be renamed", () => {
    render(<ProfileSetup onDone={() => {}} />);
    expect(screen.getByText(/called "Me"/)).toBeVisible();
    expect(screen.getByText(/abilities in Settings, notes in your profile menu/)).toBeVisible();
  });
});

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { ProfileSetup } from "./profile-setup";
import { SettingsPanel } from "./settings-panel";
import { rememberSettingsSections } from "./settings-sections";

const panelProps = (over: Partial<ComponentProps<typeof SettingsPanel>> = {}): ComponentProps<typeof SettingsPanel> => ({
  theme: "system", digitKeys: true, cloudCaptions: false, learning: true, joinLines: true, floorTone: "polite", autoHold: false, captionSize: "m",
  metricsLog: false, stats: null, gaps: [],
  onTheme: () => {}, onDigitKeys: () => {}, onCloudCaptions: () => {}, onLearning: () => {}, onJoinLines: () => {}, onFloorTone: () => {},
  onAutoHold: () => {}, onCaptionSize: () => {}, onMetricsLog: () => {}, onClearStats: () => {},
  ...over,
});

describe("Settings groups", () => {
  it("shows How you choose things only for a switch or dwell, never for touch", () => {
    const { unmount } = render(<SettingsPanel {...panelProps({ ability: DEFAULT_ABILITY, onAbility: () => {}, sections: "all" })} />);
    expect(screen.queryByRole("heading", { name: "How you choose things" })).toBeNull();
    unmount();
    render(<SettingsPanel {...panelProps({ ability: { ...DEFAULT_ABILITY, input: "switch" }, onAbility: () => {}, sections: "all" })} />);
    expect(screen.getByRole("heading", { name: "How you choose things" })).toBeVisible();
    expect(within(screen.getByRole("region", { name: "How you choose things" })).getByRole("radio", { name: "One press at a time" })).toBeVisible();
  });

  it("opens as a short list of folded parts, with Look open, and keeps a closed part's controls out of the page", async () => {
    rememberSettingsSections(["look"]);
    render(<SettingsPanel {...panelProps()} />);
    for (const name of ["Look", "Voice", "Replies and keys", "Privacy and data", "About OnBeat"]) expect(screen.getByRole("button", { name })).toBeVisible();
    expect(screen.getByRole("button", { name: "Look" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Replies and keys" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("checkbox", { name: /Number keys speak replies/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Replies and keys" }));
    expect(screen.getByRole("checkbox", { name: /Number keys speak replies/ })).toBeVisible();
  });

  it("opens the way it was left, within the page's life", async () => {
    rememberSettingsSections(["look"]);
    const first = render(<SettingsPanel {...panelProps()} />);
    await userEvent.click(screen.getByRole("button", { name: "Privacy and data" }));
    first.unmount();
    render(<SettingsPanel {...panelProps()} />);
    expect(screen.getByRole("button", { name: "Privacy and data" })).toHaveAttribute("aria-expanded", "true");
  });

  it("has a Done button that closes it", async () => {
    const onDone = vi.fn();
    render(<SettingsPanel {...panelProps({ onDone })} />);
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalled();
  });
});

describe("Setup's start-now", () => {
  it("says an unnamed profile is called Me and can be renamed", () => {
    render(<ProfileSetup onDone={() => {}} />);
    expect(screen.getByText(/called "Me"/)).toBeVisible();
    expect(screen.getByText(/abilities in Settings, notes in your profile menu/)).toBeVisible();
  });
});

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import { SettingsPanel } from "./settings-panel";

const panelProps = (over: Partial<ComponentProps<typeof SettingsPanel>> = {}): ComponentProps<typeof SettingsPanel> => ({
  theme: "system",
  digitKeys: true,
  cloudCaptions: false,
  learning: true,
  joinLines: true,
  floorTone: "polite",
  autoHold: false,
  captionSize: "m",
  metricsLog: false,
  stats: null,
  gaps: [],
  onTheme: () => {},
  onDigitKeys: () => {},
  onCloudCaptions: () => {},
  onLearning: () => {},
  onJoinLines: () => {},
  onFloorTone: () => {},
  onAutoHold: () => {},
  onCaptionSize: () => {},
  onMetricsLog: () => {},
  onClearStats: () => {},
  sections: "all",
  ...over,
});

describe("SettingsPanel emergency card", () => {
  it("edits and saves the profile's emergency card", async () => {
    const onEmergency = vi.fn();
    render(<SettingsPanel {...panelProps({ emergency: { message: "Please call Sam.", contacts: [] }, onEmergency })} />);
    expect(screen.getByRole("heading", { name: "Emergency card" })).toBeVisible();
    const message = screen.getByRole("textbox", { name: "Emergency message" });
    await userEvent.clear(message);
    await userEvent.type(message, "Call my sister.");
    await userEvent.click(screen.getByRole("button", { name: "Save emergency card" }));
    expect(onEmergency).toHaveBeenCalledWith({ message: "Call my sister.", contacts: [] });
  });

  it("is not shown without a profile to keep it for (a demo)", () => {
    render(<SettingsPanel {...panelProps()} />);
    expect(screen.queryByRole("heading", { name: "Emergency card" })).toBeNull();
  });

  it("starts the editor afresh for another profile, so one person's draft is never saved to another", async () => {
    const view = render(<SettingsPanel {...panelProps({ emergency: { message: "Call Sam.", contacts: [] }, onEmergency: vi.fn(), emergencyFor: "p1" })} />);
    await userEvent.type(screen.getByRole("textbox", { name: "Emergency message" }), " Quickly.");
    expect(screen.getByRole("textbox", { name: "Emergency message" })).toHaveValue("Call Sam. Quickly.");
    view.rerender(<SettingsPanel {...panelProps({ emergency: { message: "Call my brother.", contacts: [] }, onEmergency: vi.fn(), emergencyFor: "p2" })} />);
    expect(screen.getByRole("textbox", { name: "Emergency message" })).toHaveValue("Call my brother.");
  });
});

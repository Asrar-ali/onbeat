import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AskPrepSheet } from "./ask-prep-sheet";

const sheet = {
  questions: [],
  medications: [],
  changes: ["My arm is worse at night."],
  offered: [
    { text: "My arm pain is worse at night.", source: "added" as const, detail: "pain", part: "changes" as const },
    { text: "Can we work on walking further?", source: "added" as const, part: "questions" as const },
  ],
};

describe("AskPrepSheet medications (final review)", () => {
  const withMed = { ...sheet, offered: [{ text: "baclofen 10 mg", source: "notes" as const, part: "medications" as const }] };

  it("leaves an offered medication off what is printed or shared until the person ticks it", async () => {
    const onShare = vi.fn();
    const onPrint = vi.fn();
    render(<AskPrepSheet sheet={withMed} onPrint={onPrint} onShare={onShare} />);
    const box = screen.getByRole("checkbox", { name: "baclofen 10 mg" });
    expect(box).not.toBeChecked();
    await userEvent.click(screen.getByRole("button", { name: "Print" }));
    expect(onPrint).toHaveBeenLastCalledWith("Visit sheet\n\nWhat changed\n- My arm is worse at night.");
    await userEvent.click(box);
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(onShare).toHaveBeenLastCalledWith("Visit sheet\n\nMy medications\n- baclofen 10 mg\n\nWhat changed\n- My arm is worse at night.");
  });
});

describe("AskPrepSheet (UX-01)", () => {
  it("puts only the person's own words on the sheet, and lists the rest unticked with why", async () => {
    const onShare = vi.fn();
    render(<AskPrepSheet sheet={sheet} onPrint={vi.fn()} onShare={onShare} />);
    const offered = screen.getByRole("region", { name: "Not on your sheet" });
    expect(within(offered).getAllByRole("checkbox").every((b) => !(b as HTMLInputElement).checked)).toBe(true);
    expect(within(offered).getByRole("checkbox", { name: "My arm pain is worse at night." })).toHaveAccessibleDescription(/Added by OnBeat.*"pain"/);
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(onShare).toHaveBeenLastCalledWith("Visit sheet\n\nWhat changed\n- My arm is worse at night.");
  });

  it("adds a line to the sheet only when the person ticks it", async () => {
    const onShare = vi.fn();
    render(<AskPrepSheet sheet={sheet} onPrint={vi.fn()} onShare={onShare} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Can we work on walking further?" }));
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(onShare).toHaveBeenLastCalledWith("Visit sheet\n\nMy questions\n- Can we work on walking further?\n\nWhat changed\n- My arm is worse at night.");
  });

  it("makes each tick box the person's target size, and reachable by a switch (review I7)", async () => {
    const { CapacityProvider } = await import("@/harness/ability/capacity-context");
    const { adaptation } = await import("@/harness/ability/capacity");
    const { DEFAULT_ABILITY } = await import("@/harness/ability/profile");
    const { ScanProvider } = await import("@/harness/input/use-scanning");
    const value = { profile: DEFAULT_ABILITY, mode: "minimal" as const, adaptation: adaptation("minimal", DEFAULT_ABILITY) };
    render(
      <CapacityProvider value={value}>
        <ScanProvider>
          <AskPrepSheet sheet={sheet} onPrint={vi.fn()} onShare={vi.fn()} />
        </ScanProvider>
      </CapacityProvider>,
    );
    const half = Math.max(32, Math.round(value.adaptation.targetPx / 2));
    expect(screen.getByRole("checkbox", { name: "Can we work on walking further?" })).toHaveStyle({ width: `${half}px`, height: `${half}px` });
    expect(screen.getByText("Can we work on walking further?")).toHaveStyle({ minHeight: `${Math.max(48, value.adaptation.targetPx)}px` });
}, 60_000);
});

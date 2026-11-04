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
});

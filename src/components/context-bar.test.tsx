import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ContextButton, ContextChips } from "./context-bar";

const props = (over: Partial<Parameters<typeof ContextChips>[0]> = {}) => ({
  places: [],
  people: [],
  offTheRecord: false,
  onChange: vi.fn(),
  onOffTheRecord: vi.fn(),
  ...over,
});

describe("ContextChips", () => {
  it("has an Off the record switch that says whether it is on", async () => {
    const onOffTheRecord = vi.fn();
    const { rerender } = render(<ContextChips {...props({ onOffTheRecord })} />);
    const toggle = screen.getByRole("button", { name: "Off the record" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(toggle).toHaveAccessibleDescription(/Nothing from this conversation is queued for suggested notes/);
    await userEvent.click(toggle);
    expect(onOffTheRecord).toHaveBeenCalledWith(true);
    rerender(<ContextChips {...props({ onOffTheRecord, offTheRecord: true })} />);
    expect(screen.getByRole("button", { name: "Off the record" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Off the record" }));
    expect(onOffTheRecord).toHaveBeenLastCalledWith(false);
  });

  it("is at least 48 px tall", () => {
    render(<ContextChips {...props()} />);
    expect(screen.getByRole("button", { name: "Off the record" })).toHaveClass("min-h-12");
  });
});

describe("ContextButton", () => {
  it("shows in words, under the chip, that the conversation is off the record", () => {
    const { rerender } = render(<ContextButton {...props()} />);
    expect(screen.queryByText(/Off the record\./)).toBeNull();
    rerender(<ContextButton {...props({ offTheRecord: true })} />);
    expect(screen.getByText("Off the record. No notes are suggested and captions stay on this device.")).toBeVisible();
    expect(screen.getByRole("button", { name: /^Where and who/ })).toHaveAccessibleName(/off the record/);
  });

  it("turns it on from the Where and who sheet", async () => {
    const onOffTheRecord = vi.fn();
    render(<ContextButton {...props({ onOffTheRecord })} />);
    await userEvent.click(screen.getByRole("button", { name: /^Where and who/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Where and who" }));
    const box = sheet.getByRole("checkbox", { name: "Off the record" });
    expect(box).not.toBeChecked();
    expect(box).toHaveAccessibleDescription(/Nothing from this conversation is queued for suggested notes/);
    await userEvent.click(box);
    expect(onOffTheRecord).toHaveBeenCalledWith(true);
  });
});

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ShowToPartner, sizeFor } from "./show-to-partner";

describe("ShowToPartner", () => {
  it("shows the last spoken line and follows a new one", () => {
    const { rerender } = render(<ShowToPartner line="Water, please." draft="" onBack={vi.fn()} />);
    expect(screen.getByText("Water, please.")).toBeVisible();
    rerender(<ShowToPartner line="Thank you." draft="" onBack={vi.fn()} />);
    expect(screen.getByText("Thank you.")).toBeVisible();
    expect(screen.queryByText("Water, please.")).toBeNull();
  });

  it("shows the typed text only while nothing has been spoken", () => {
    const { rerender } = render(<ShowToPartner line={null} draft="I need" onBack={vi.fn()} />);
    expect(screen.getByText("I need")).toBeVisible();
    rerender(<ShowToPartner line="Hello." draft="I need" onBack={vi.fn()} />);
    expect(screen.queryByText("I need")).toBeNull();
  });

  it("says when there is nothing yet", () => {
    render(<ShowToPartner line={null} draft="" onBack={vi.fn()} />);
    expect(screen.getByText(/Nothing has been said yet/)).toBeVisible();
  });

  it("flips 180 degrees and back, leaving the buttons upright", async () => {
    render(<ShowToPartner line="Hi" draft="" onBack={vi.fn()} />);
    const text = screen.getByText("Hi");
    const flip = screen.getByRole("button", { name: "Flip" });
    expect(text).toHaveAttribute("data-flipped", "false");
    await userEvent.click(flip);
    expect(text).toHaveAttribute("data-flipped", "true");
    expect(text.className).toContain("rotate-180");
    expect(flip.className).not.toContain("rotate-180");
    await userEvent.click(flip);
    expect(text).toHaveAttribute("data-flipped", "false");
  });

  it("leaves with Back or Escape", async () => {
    const onBack = vi.fn();
    render(<ShowToPartner line="Hi" draft="" onBack={onBack} />);
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    await userEvent.keyboard("{Escape}");
    expect(onBack).toHaveBeenCalledTimes(2);
  });

  it("uses smaller type for longer lines", () => {
    expect(sizeFor("Hi")).not.toBe(sizeFor("x".repeat(100)));
  });
});

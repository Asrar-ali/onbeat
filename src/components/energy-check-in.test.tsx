import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EnergyCheckIn } from "./energy-check-in";

describe("EnergyCheckIn", () => {
  it("asks once, with three big buttons and a Skip", () => {
    render(<EnergyCheckIn onPick={vi.fn()} onSkip={vi.fn()} />);
    expect(screen.getByRole("group", { name: "How is your energy today?" })).toBeInTheDocument();
    for (const name of ["Good", "Okay", "Low"]) expect(screen.getByRole("button", { name })).toHaveClass("min-h-[4.5rem]");
    expect(screen.getByRole("button", { name: "Skip" })).toBeInTheDocument();
  });

  it("gives back the one that was tapped", async () => {
    const onPick = vi.fn();
    render(<EnergyCheckIn onPick={onPick} onSkip={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Low" }));
    expect(onPick).toHaveBeenCalledWith("low");
    await userEvent.click(screen.getByRole("button", { name: "Good" }));
    expect(onPick).toHaveBeenLastCalledWith("good");
  });

  it("Skip picks nothing", async () => {
    const onPick = vi.fn();
    const onSkip = vi.fn();
    render(<EnergyCheckIn onPick={onPick} onSkip={onSkip} />);
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
  });
});

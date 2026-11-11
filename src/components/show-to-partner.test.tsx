import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adaptation } from "@/harness/ability/capacity";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { ScanProvider } from "@/harness/input/use-scanning";
import { forgetSettings, setScanMode } from "@/lib/settings";
import { FloorBar } from "./floor-bar";
import { largestFit, MIN_FONT_PX, ShowToPartner } from "./show-to-partner";

describe("ShowToPartner", () => {
  it("shows the last spoken line and follows a new one", () => {
    const { rerender } = render(<ShowToPartner line="Water, please." draft="" onBack={vi.fn()} />);
    expect(screen.getByText("Water, please.")).toBeVisible();
    rerender(<ShowToPartner line="Thank you." draft="" onBack={vi.fn()} />);
    expect(screen.getByText("Thank you.")).toBeVisible();
    expect(screen.queryByText("Water, please.")).toBeNull();
  });

  it("never shows typed text unless 'Show what I'm typing' is on, then labels it Typing", async () => {
    render(<ShowToPartner line="Hello." draft="I need" onBack={vi.fn()} />);
    expect(screen.queryByText("I need")).toBeNull();
    expect(screen.queryByText("Typing…")).toBeNull();
    const toggle = screen.getByRole("checkbox", { name: "Show what I'm typing" });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(screen.getByText("I need")).toBeVisible();
    expect(screen.getByText("Typing…")).toBeVisible();
    expect(screen.queryByText("Hello.")).toBeNull();
    await userEvent.click(toggle);
    expect(screen.getByText("Hello.")).toBeVisible();
    expect(screen.queryByText("I need")).toBeNull();
  });

  it("with the toggle on and nothing typed, still shows the last line", async () => {
    render(<ShowToPartner line="Hello." draft="  " onBack={vi.fn()} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Show what I'm typing" }));
    expect(screen.getByText("Hello.")).toBeVisible();
    expect(screen.queryByText("Typing…")).toBeNull();
  });

  it("is off again each time it opens", async () => {
    const first = render(<ShowToPartner line="Hello." draft="I need" onBack={vi.fn()} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Show what I'm typing" }));
    first.unmount();
    render(<ShowToPartner line="Hello." draft="I need" onBack={vi.fn()} />);
    expect(screen.getByRole("checkbox", { name: "Show what I'm typing" })).not.toBeChecked();
    expect(screen.queryByText("I need")).toBeNull();
  });

  it("says when there is nothing yet", () => {
    render(<ShowToPartner line={null} draft="" onBack={vi.fn()} />);
    expect(screen.getByText(/Nothing has been said yet/)).toBeVisible();
  });

  it("flips 180 degrees and back, leaving the buttons upright", async () => {
    render(<ShowToPartner line="Hi" draft="" onBack={vi.fn()} />);
    const box = screen.getByText("Hi").parentElement!;
    const flip = screen.getByRole("button", { name: "Flip" });
    expect(box).toHaveAttribute("data-flipped", "false");
    await userEvent.click(flip);
    expect(box).toHaveAttribute("data-flipped", "true");
    expect(box.className).toContain("rotate-180");
    expect(flip.className).not.toContain("rotate-180");
    await userEvent.click(flip);
    expect(box).toHaveAttribute("data-flipped", "false");
  });

  it("is a modal dialog that leaves with Back or Escape", async () => {
    const onBack = vi.fn();
    const { rerender } = render(<ShowToPartner line="Hi" draft="" onBack={onBack} />);
    expect(document.querySelector("dialog")).toHaveAttribute("open");
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledTimes(1);
    rerender(<ShowToPartner line="Hi" draft="" onBack={onBack} />);
  });

  it("leaves with Escape without the screen behind seeing the key", () => {
    const onBack = vi.fn();
    const behind = vi.fn();
    document.addEventListener("keydown", behind);
    render(<ShowToPartner line="Hi" draft="" onBack={onBack} />);
    fireEvent.keyDown(screen.getByRole("button", { name: "Flip" }), { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(behind).not.toHaveBeenCalled();
    document.removeEventListener("keydown", behind);
  });
});

describe("largestFit", () => {
  it("takes the biggest size that fits, never below the minimum", () => {
    expect(largestFit(200, () => true)).toBe(200);
    expect(largestFit(200, (px) => px <= 120)).toBe(120);
    expect(largestFit(200, () => false)).toBe(MIN_FONT_PX);
    expect(largestFit(40, () => true)).toBe(MIN_FONT_PX);
  });
});

describe("a switch user in Show to partner", () => {
  const key = (k: string) => fireEvent.keyDown(document.body, { key: k, code: k === " " ? "Space" : k });
  const where = () => document.querySelector('[aria-label="Switch controls"] [role=status]')?.textContent ?? "";
  beforeEach(() => {
    localStorage.clear();
    forgetSettings();
    setScanMode("step");
  });
  afterEach(() => forgetSettings());

  it("scans only the overlay's own controls, not the screen behind it", async () => {
    const value = { profile: DEFAULT_ABILITY, mode: "minimal" as const, adaptation: { ...adaptation("minimal", DEFAULT_ABILITY), scanning: true, confirmAmbiguous: false } };
    render(
      <CapacityProvider value={value}>
        <ScanProvider>
          <FloorBar tone="polite" onSay={vi.fn()} />
          <ShowToPartner line="Hi" draft="" onBack={vi.fn()} />
        </ScanProvider>
      </CapacityProvider>,
    );
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))));
    // The panel is the only thing scanned: the highlight starts on its first control, not on the screen behind.
    const seen = new Set<string>();
    for (let i = 0; i < 8; i++) {
      seen.add(where());
      key(" ");
    }
    const names = [...seen].join(" | ");
    expect(names).toContain("Back");
    expect(names).toContain("Flip");
    expect(names).toMatch(/Show what I'm typing/);
    expect(names).not.toMatch(/Floor|Thanks|Yes|No/);
  });
});

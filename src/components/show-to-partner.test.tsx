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
    const { rerender } = render(<ShowToPartner onDraftChange={vi.fn()} onSpeak={vi.fn(() => true)} line="Water, please." draft="" onBack={vi.fn()} />);
    expect(screen.getByText("Water, please.")).toBeVisible();
    rerender(<ShowToPartner onDraftChange={vi.fn()} onSpeak={vi.fn(() => true)} line="Thank you." draft="" onBack={vi.fn()} />);
    expect(screen.getByText("Thank you.")).toBeVisible();
    expect(screen.queryByText("Water, please.")).toBeNull();
  });

  it("never shows typed text unless 'Show what I'm typing' is on, then it is the big box, labelled Typing", async () => {
    render(<ShowToPartner onDraftChange={vi.fn()} onSpeak={vi.fn(() => true)} line="Hello." draft="I need" onBack={vi.fn()} />);
    expect(screen.queryByDisplayValue("I need")).toBeNull();
    expect(screen.queryByText("Typing…")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    const toggle = screen.getByRole("checkbox", { name: "Show what I'm typing" });
    expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    expect(screen.getByRole("textbox", { name: "What to say" })).toHaveValue("I need");
    expect(screen.getByText("Typing…")).toBeVisible();
    expect(screen.queryByText("Hello.")).toBeNull();
    await userEvent.click(toggle);
    expect(screen.getByText("Hello.")).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("typing in the box changes the draft, and Speak says it through the normal path", async () => {
    const onDraftChange = vi.fn();
    const onSpeak = vi.fn(() => true);
    const { rerender } = render(<ShowToPartner line={null} draft="" onDraftChange={onDraftChange} onSpeak={onSpeak} onBack={vi.fn()} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Show what I'm typing" }));
    expect(screen.getByRole("button", { name: "Speak" })).toBeDisabled();
    await userEvent.type(screen.getByRole("textbox", { name: "What to say" }), "a");
    expect(onDraftChange).toHaveBeenCalledWith("a");
    rerender(<ShowToPartner line={null} draft="Water, please." onDraftChange={onDraftChange} onSpeak={onSpeak} onBack={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Speak" }));
    expect(onSpeak).toHaveBeenCalledWith("Water, please.");
    // Said: the box goes and the spoken line shows, once it was played.
    expect(screen.queryByRole("textbox")).toBeNull();
    rerender(<ShowToPartner line="Water, please." draft="" onDraftChange={onDraftChange} onSpeak={onSpeak} onBack={vi.fn()} />);
    expect(screen.getByText("Water, please.")).toBeVisible();
  });

  it("keeps the box when nothing was said", async () => {
    render(<ShowToPartner line={null} draft="Hi" onDraftChange={vi.fn()} onSpeak={vi.fn(() => false)} onBack={vi.fn()} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Show what I'm typing" }));
    await userEvent.click(screen.getByRole("button", { name: "Speak" }));
    expect(screen.getByRole("textbox", { name: "What to say" })).toBeVisible();
  });

  it("is off again each time it opens", async () => {
    const first = render(<ShowToPartner onDraftChange={vi.fn()} onSpeak={vi.fn(() => true)} line="Hello." draft="I need" onBack={vi.fn()} />);
    await userEvent.click(screen.getByRole("checkbox", { name: "Show what I'm typing" }));
    first.unmount();
    render(<ShowToPartner onDraftChange={vi.fn()} onSpeak={vi.fn(() => true)} line="Hello." draft="I need" onBack={vi.fn()} />);
    expect(screen.getByRole("checkbox", { name: "Show what I'm typing" })).not.toBeChecked();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("says when there is nothing yet", () => {
    render(<ShowToPartner onDraftChange={vi.fn()} onSpeak={vi.fn(() => true)} line={null} draft="" onBack={vi.fn()} />);
    expect(screen.getByText(/Nothing has been said yet/)).toBeVisible();
  });

  it("flips 180 degrees and back, leaving the buttons upright", async () => {
    render(<ShowToPartner onDraftChange={vi.fn()} onSpeak={vi.fn(() => true)} line="Hi" draft="" onBack={vi.fn()} />);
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
    const { rerender } = render(<ShowToPartner onDraftChange={vi.fn()} onSpeak={vi.fn(() => true)} line="Hi" draft="" onBack={onBack} />);
    expect(document.querySelector("dialog")).toHaveAttribute("open");
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onBack).toHaveBeenCalledTimes(1);
    rerender(<ShowToPartner onDraftChange={vi.fn()} onSpeak={vi.fn(() => true)} line="Hi" draft="" onBack={onBack} />);
  });

  it("leaves with Escape without the screen behind seeing the key", () => {
    const onBack = vi.fn();
    const behind = vi.fn();
    document.addEventListener("keydown", behind);
    render(<ShowToPartner onDraftChange={vi.fn()} onSpeak={vi.fn(() => true)} line="Hi" draft="" onBack={onBack} />);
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
          <ShowToPartner onDraftChange={vi.fn()} onSpeak={vi.fn(() => true)} line="Hi" draft="" onBack={vi.fn()} />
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

  it("with typing on, the box and Speak are scanned too, and nothing behind is", async () => {
    const value = { profile: DEFAULT_ABILITY, mode: "minimal" as const, adaptation: { ...adaptation("minimal", DEFAULT_ABILITY), scanning: true, confirmAmbiguous: false } };
    render(
      <CapacityProvider value={value}>
        <ScanProvider>
          <FloorBar tone="polite" onSay={vi.fn()} />
          <ShowToPartner line="Hi" draft="Water" onDraftChange={vi.fn()} onSpeak={vi.fn(() => true)} onBack={vi.fn()} />
        </ScanProvider>
      </CapacityProvider>,
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Show what I'm typing" }));
    await act(async () => void (await new Promise((r) => setTimeout(r, 80))));
    const seen = new Set<string>();
    for (let i = 0; i < 10; i++) {
      seen.add(where());
      key(" ");
    }
    const names = [...seen].join(" | ");
    for (const want of ["Back", "Flip", "Show what I'm typing", "What to say", "Speak"]) expect(names).toContain(want);
    expect(names).not.toMatch(/Floor|Thanks/);
  });
});

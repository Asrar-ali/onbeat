import { render, renderHook, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FloorBar, FLOOR_LINES, holdLine, useAutoHold } from "./floor-bar";

const openAll = () => userEvent.click(screen.getByRole("button", { name: "More phrases" }));
const names = () => within(screen.getByRole("group", { name: "Say right away" })).getAllByRole("button").filter((b) => !b.hasAttribute("aria-expanded")).map((b) => b.textContent);

describe("FloorBar", () => {
  it("offers the polite set in order", async () => {
    render(<FloorBar tone="polite" onSay={vi.fn()} />);
    await openAll();
    expect(names()).toEqual(["Please wait, I'm typing.", "Mm-hmm.", "Ha!", "Wait, I have more.", "Going back to what you said."]);
  });

  it("offers the casual set in order", async () => {
    render(<FloorBar tone="casual" onSay={vi.fn()} />);
    await openAll();
    expect(names()).toEqual(["Hold on, typing.", "Mm-hmm.", "Ha!", "Wait, more coming.", "Back to that."]);
  });

  it("says the line that is tapped, once", async () => {
    const onSay = vi.fn();
    render(<FloorBar tone="polite" onSay={onSay} />);
    await openAll();
    await userEvent.click(screen.getByRole("button", { name: "Wait, I have more." }));
    expect(onSay).toHaveBeenCalledExactlyOnceWith("Wait, I have more.");
  });

  it("works from the keyboard", async () => {
    const onSay = vi.fn();
    render(<FloorBar tone="casual" onSay={onSay} />);
    await openAll();
    screen.getByRole("button", { name: "Hold on, typing." }).focus();
    expect(screen.getByRole("button", { name: "Hold on, typing." })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.keyboard(" ");
    expect(onSay.mock.calls).toEqual([["Hold on, typing."], ["Ha!"]]);
  });

  it("keeps every target at least 44 px tall (48 from 640 px)", async () => {
    render(<FloorBar tone="polite" onSay={vi.fn()} />);
    await openAll();
    for (const b of within(screen.getByRole("group", { name: "Say right away" })).getAllByRole("button")) expect(b).toHaveClass("min-h-11", "sm:min-h-12");
  });

  it("leaves out a line that is also a quick reaction, keeping the hold line first", async () => {
    render(<FloorBar tone="polite" onSay={vi.fn()} duplicatesOf={["Mm-hmm", "Ha"]} />);
    await openAll();
    expect(names()).toEqual(["Please wait, I'm typing.", "Wait, I have more.", "Going back to what you said."]);
  });

  it("has a More button that opens the other lines in place and says so", async () => {
    render(<FloorBar tone="polite" onSay={vi.fn()} />);
    const more = screen.getByRole("button", { name: "More phrases" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    expect(more).toHaveClass("min-h-11", "sm:min-h-12");
    // Closed, only the hold line is drawn (jsdom has no stylesheet, so the class is what says it).
    expect(names()).toEqual(["Please wait, I'm typing."]);
    expect(screen.getByText("Ha!", { selector: "button" })).toHaveAttribute("hidden");
    await userEvent.click(more);
    expect(screen.getByRole("button", { name: "Ha!" })).not.toHaveAttribute("hidden");
    expect(screen.getByRole("button", { name: "Fewer phrases" })).toHaveAttribute("aria-expanded", "true");
    expect(names()[0]).toBe("Please wait, I'm typing.");
  });

  it("has a laugh as the only line with an exclamation mark", () => {
    const withBang = Object.values(FLOOR_LINES).flatMap((set) => set.filter((l) => l.includes("!")));
    expect(withBang).toEqual(["Ha!", "Ha!"]);
  });

  it("holds with the first line of the set", () => {
    expect(holdLine("polite")).toBe("Please wait, I'm typing.");
    expect(holdLine("casual")).toBe("Hold on, typing.");
  });
});

describe("useAutoHold", () => {
  type Args = Parameters<typeof useAutoHold>[0];
  /** The hook's inputs as they change over a conversation. */
  const setup = (first: Partial<Args> = {}) => {
    const onHold = vi.fn();
    let args: Args = { enabled: true, partnerTalking: false, turnKey: "t0", typed: "", speaking: false, onHold, ...first };
    const hook = renderHook((props: Args) => useAutoHold(props), { initialProps: args });
    return {
      onHold,
      change: (next: Partial<Args>) => {
        args = { ...args, ...next };
        hook.rerender(args);
      },
    };
  };

  it("holds when typing starts while the other person is talking", () => {
    const { onHold, change } = setup({ partnerTalking: true });
    change({ typed: "h" });
    expect(onHold).toHaveBeenCalledTimes(1);
  });

  it("holds once for a turn, however much is typed", () => {
    const { onHold, change } = setup({ partnerTalking: true });
    change({ typed: "h" });
    change({ typed: "hi" });
    change({ typed: "hi t" });
    expect(onHold).toHaveBeenCalledTimes(1);
  });

  it("holds again in the next turn", () => {
    const { onHold, change } = setup({ partnerTalking: true });
    change({ typed: "h" });
    // Their turn ends (it becomes a line), then they talk again.
    change({ partnerTalking: false, turnKey: "t1" });
    change({ typed: "hi" });
    expect(onHold).toHaveBeenCalledTimes(1);
    change({ partnerTalking: true });
    change({ typed: "hi t" });
    expect(onHold).toHaveBeenCalledTimes(2);
  });

  it("does not hold again when their caption blinks empty in the middle of the same turn", () => {
    const { onHold, change } = setup({ partnerTalking: true });
    change({ typed: "h" });
    expect(onHold).toHaveBeenCalledTimes(1);
    // The caption is cleared (for example hearing paused for a line) and comes back, with no turn ended.
    change({ partnerTalking: false });
    change({ partnerTalking: true });
    change({ typed: "hi" });
    change({ partnerTalking: false });
    change({ typed: "hi t" });
    change({ partnerTalking: true });
    change({ typed: "hi th" });
    expect(onHold).toHaveBeenCalledTimes(1);
  });

  it("does nothing while it is off", () => {
    const { onHold, change } = setup({ enabled: false, partnerTalking: true });
    change({ typed: "h" });
    expect(onHold).not.toHaveBeenCalled();
  });

  it("does nothing when the other person is not talking", () => {
    const { onHold, change } = setup();
    change({ typed: "h" });
    expect(onHold).not.toHaveBeenCalled();
  });

  it("waits for typing, not for the other person to start with words already in the box", () => {
    const { onHold, change } = setup({ typed: "hello" });
    change({ partnerTalking: true });
    expect(onHold).not.toHaveBeenCalled();
    change({ typed: "hello t" });
    expect(onHold).toHaveBeenCalledTimes(1);
  });

  it("does not hold on clearing the box", () => {
    const { onHold, change } = setup({ partnerTalking: true, typed: "hello" });
    change({ typed: "" });
    expect(onHold).not.toHaveBeenCalled();
  });

  it("does not cut off a line of the user's own that is being spoken", () => {
    const { onHold, change } = setup({ partnerTalking: true, speaking: true });
    change({ typed: "h" });
    expect(onHold).not.toHaveBeenCalled();
  });
});

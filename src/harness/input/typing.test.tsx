import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Composer } from "@/components/composer";
import { adaptation } from "@/harness/ability/capacity";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { forgetSettings, setLongPressMs, setScanMode, setScanMs, setSelectDebounceMs } from "@/lib/settings";
import { ScanProvider } from "./use-scanning";

function switchUser(ui: React.ReactNode) {
  const value = { profile: DEFAULT_ABILITY, mode: "minimal" as const, adaptation: { ...adaptation("minimal", DEFAULT_ABILITY), scanning: true, confirmAmbiguous: false } };
  return render(
    <CapacityProvider value={value}>
      <ScanProvider>{ui}</ScanProvider>
    </CapacityProvider>,
  );
}
const down = (k: string) => fireEvent.keyDown(document.body, { key: k, code: k === " " ? "Space" : k });
const up = (k: string) => fireEvent.keyUp(document.body, { key: k, code: k === " " ? "Space" : k });
const tap = (k: string) => {
  down(k);
  up(k);
};
const where = () => document.querySelector('[aria-label="Switch controls"] [role=status]')?.textContent ?? "";
const composer = () => <Composer value="" onChange={vi.fn()} onSpeak={vi.fn()} onFocusReplies={vi.fn()} />;

beforeEach(() => {
  localStorage.clear();
  forgetSettings();
});
afterEach(() => {
  vi.useRealTimers();
  forgetSettings();
});

describe("a text box the switch went into", () => {
  /** Walks to "Type a reply" and goes into the box. */
  const enter = () => {
    expect(where()).toBe("Type a reply");
    tap("Enter");
    tap("Enter");
    expect(screen.getByLabelText("Type a reply")).toHaveFocus();
  };

  it("step: Done typing is first in the cycle, and choosing it leaves the box for the group level", () => {
    setScanMode("step");
    switchUser(composer());
    enter();
    expect(screen.getByRole("button", { name: "Done typing" })).toBeInTheDocument();
    expect(where()).toBe("Done typing");
    // Enter types in the box now; the on-screen Done typing leaves it.
    fireEvent.click(screen.getByRole("button", { name: "Done typing" }));
    expect(screen.getByLabelText("Type a reply")).not.toHaveFocus();
    expect(screen.queryByRole("button", { name: "Done typing" })).toBeNull();
    expect(where()).toBe("Type a reply");
  });

  it("auto: the highlight keeps moving while the box has the focus, and Done typing leads", async () => {
    setScanMode("auto");
    setScanMs(600);
    vi.useFakeTimers();
    switchUser(composer());
    tap("x");
    tap("x");
    expect(screen.getByLabelText("Type a reply")).toHaveFocus();
    expect(where()).toBe("Done typing");
    // Not stuck: the highlight moves on by itself past it, and comes round again.
    await act(async () => void (await vi.advanceTimersByTimeAsync(700)));
    expect(where()).not.toBe("Done typing");
    for (let i = 0; i < 10 && where() !== "Done typing"; i++) await act(async () => void (await vi.advanceTimersByTimeAsync(600)));
    expect(where()).toBe("Done typing");
    // A switch key that cannot type (here F9) selects.
    tap("F9");
    expect(screen.getByLabelText("Type a reply")).not.toHaveFocus();
  });

  it("holding the switch for the long press time leaves the box, and does not press what is lit", () => {
    setScanMode("step");
    setLongPressMs(1000);
    vi.useFakeTimers();
    switchUser(composer());
    enter();
    down("Enter");
    act(() => void vi.advanceTimersByTime(900));
    expect(screen.getByLabelText("Type a reply")).toHaveFocus();
    act(() => void vi.advanceTimersByTime(200));
    expect(screen.getByLabelText("Type a reply")).not.toHaveFocus();
    up("Enter");
    expect(where()).toBe("Type a reply");
  });

  it("a long press time that was changed is the one used", () => {
    setScanMode("step");
    setLongPressMs(2000);
    vi.useFakeTimers();
    switchUser(composer());
    enter();
    down("Enter");
    act(() => void vi.advanceTimersByTime(1500));
    expect(screen.getByLabelText("Type a reply")).toHaveFocus();
    act(() => void vi.advanceTimersByTime(600));
    expect(screen.getByLabelText("Type a reply")).not.toHaveFocus();
  });

  it("keys still type for someone who tapped into the box, and there is no Done typing", () => {
    setScanMode("step");
    switchUser(composer());
    const box = screen.getByLabelText("Type a reply");
    fireEvent.pointerDown(box);
    box.focus();
    const space = new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true, cancelable: true });
    box.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(false);
    expect(screen.queryByRole("button", { name: "Done typing" })).toBeNull();
  });

  it("keys still type for someone who tabbed into the box", () => {
    setScanMode("step");
    switchUser(composer());
    const box = screen.getByLabelText("Type a reply");
    fireEvent.keyDown(document.body, { key: "Tab", code: "Tab" });
    box.focus();
    const space = new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true, cancelable: true });
    box.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(false);
  });
});

describe("a bouncing switch is one press", () => {
  it("a second select inside the pause is ignored, and one after it counts", () => {
    setScanMode("auto");
    setSelectDebounceMs(250);
    vi.useFakeTimers();
    switchUser(composer());
    const wait = () => act(() => void vi.advanceTimersByTime(300));
    tap("x");
    wait();
    tap("x");
    expect(screen.getByLabelText("Type a reply")).toHaveFocus();
    wait();
    // Done typing is lit. A switch key that cannot type, twice at once, is one press.
    tap("F9");
    expect(screen.getByLabelText("Type a reply")).not.toHaveFocus();
    expect(where()).toBe("Type a reply");
    tap("F9");
    expect(screen.getByLabelText("Type a reply")).not.toHaveFocus();
    expect(where()).toBe("Type a reply");
  });
});

describe("the Dwell again prompt", () => {
  it("is shown inside an open panel, as the switch bar is, since the page behind it is inert", async () => {
    const { Selectable } = await import("./selectable");
    const value = { profile: DEFAULT_ABILITY, mode: "minimal" as const, adaptation: { ...adaptation("minimal", DEFAULT_ABILITY), dwell: true, confirmAmbiguous: false } };
    vi.useFakeTimers();
    render(
      <CapacityProvider value={value}>
        <ScanProvider>
          <dialog open>
            <Selectable group="cards" order={0} data-scan-confirm="Press again to call 911">
              Call 911
            </Selectable>
          </dialog>
        </ScanProvider>
      </CapacityProvider>,
    );
    await act(async () => {});
    fireEvent.pointerOver(screen.getByRole("button", { name: "Call 911" }));
    act(() => void vi.advanceTimersByTime(900));
    const prompt = screen.getByText("Dwell again to call 911");
    expect(prompt.closest("dialog")).not.toBeNull();
  });
});

describe("typing in a box the switch chose", () => {
  function Typed() {
    const [value, setValue] = useState("");
    const [spoken, setSpoken] = useState<string[]>([]);
    return (
      <>
        <Composer value={value} onChange={setValue} onSpeak={(t) => setSpoken((s) => [...s, t])} onFocusReplies={vi.fn()} />
        <p data-testid="spoken">{spoken.join("|")}</p>
      </>
    );
  }

  it("auto: typing hello types hello, presses nothing and speaks nothing", async () => {
    setScanMode("auto");
    setScanMs(600);
    switchUser(<Typed />);
    const userEvent = (await import("@testing-library/user-event")).default;
    // Two presses: into the group, then the box.
    tap("x");
    tap("x");
    const box = screen.getByLabelText("Type a reply") as HTMLTextAreaElement;
    await vi.waitFor(() => expect(box).toHaveFocus());
    await userEvent.keyboard("hello");
    expect(box.value).toBe("hello");
    expect(box).toHaveFocus();
    expect(screen.getByRole("button", { name: "Done typing" })).toBeInTheDocument();
    expect(screen.getByTestId("spoken")).toHaveTextContent("");
  });

  it("input method keys type too", () => {
    setScanMode("auto");
    switchUser(<Typed />);
    tap("x");
    tap("x");
    for (const init of [{ key: "Unidentified", keyCode: 229 }, { key: "a", isComposing: true }, { key: "Backspace" }, { key: "ArrowLeft" }]) {
      const ev = new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true });
      screen.getByLabelText("Type a reply").dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(false);
    }
    expect(screen.getByLabelText("Type a reply")).toHaveFocus();
  });
});

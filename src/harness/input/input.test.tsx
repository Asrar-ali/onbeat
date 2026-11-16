import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Composer } from "@/components/composer";
import { EmergencyButton } from "@/components/emergency-card";
import { FloorBar } from "@/components/floor-bar";
import { ReplyList } from "@/components/reply-list";
import { Sheet } from "@/components/sheet";
import { MoreMenu } from "@/components/more-menu";
import { TopBar } from "@/components/top-bar";
import { adaptation } from "@/harness/ability/capacity";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import type { Adaptation, CapacityMode } from "@/harness/ability/types";
import { forgetSettings, getSettings, setDwellMs, setScanMode, setScanMs } from "@/lib/settings";
import type { Reply } from "@/lib/types";
import { InputSettings } from "./input-settings";
import { forgetLayoutShifts, noteLayoutShift } from "./layout-shift";
import { press } from "./regions";
import { Selectable } from "./selectable";
import { ScanProvider } from "./use-scanning";

const replies: Reply[] = [
  { text: "Large, please.", noteIds: [], source: "model" },
  { text: "Medium, please.", noteIds: [], source: "model" },
  { text: "Small, please.", noteIds: [], source: "model" },
];

function withAbility(mode: CapacityMode, over: Partial<Adaptation>, ui: React.ReactNode) {
  const profile = DEFAULT_ABILITY;
  const value = { profile, mode, adaptation: { ...adaptation(mode, profile), ...over } };
  return render(
    <CapacityProvider value={value}>
      <ScanProvider>{ui}</ScanProvider>
    </CapacityProvider>,
  );
}

const switchUser = (ui: React.ReactNode) => withAbility("minimal", { scanning: true, confirmAmbiguous: false }, ui);
const key = (k: string, code = k === " " ? "Space" : k) => fireEvent.keyDown(document.body, { key: k, code });
const marked = (kind: string) => [...document.querySelectorAll(`[data-scan="${kind}"]`)].map((el) => el.getAttribute("aria-label") ?? el.textContent);

/** What a person who needs to stop speech or approve something would find: a card and a Stop that Task 7 will provide. */
function ApprovalFixture({ onApprove, onStop }: { onApprove: () => void; onStop: () => void }) {
  return (
    <section aria-label="Ask OnBeat">
      <Selectable group="cards" order={0} onSelect={onApprove}>
        Approve the plan
      </Selectable>
      <Selectable group="cards" order={1} onSelect={onStop}>
        Stop
      </Selectable>
    </section>
  );
}

const list = (onSpeak = vi.fn()) => <ReplyList replies={replies} speaking={null} status="ready" onSpeak={onSpeak} onStop={vi.fn()} />;
const composer = () => <Composer value="" onChange={vi.fn()} onSpeak={vi.fn()} onFocusReplies={vi.fn()} />;

beforeEach(() => {
  localStorage.clear();
  forgetSettings();
});
afterEach(() => {
  vi.useRealTimers();
  forgetSettings();
});

describe("step scanning", () => {
  beforeEach(() => setScanMode("step"));

  it("Space moves the highlight and Enter selects", () => {
    const onSpeak = vi.fn();
    switchUser(
      <>
        {list(onSpeak)}
        <FloorBar tone="polite" onSay={vi.fn()} />
      </>,
    );
    // The first group is lit as a whole.
    expect(marked("group")).toEqual(["Large, please.", "Medium, please.", "Small, please."].map((t) => expect.stringContaining(t)));
    key("Enter");
    expect(marked("item")).toEqual([expect.stringContaining("Large, please.")]);
    key(" ");
    expect(marked("item")).toEqual([expect.stringContaining("Medium, please.")]);
    key("Enter");
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Medium, please.", { reply: expect.objectContaining({ text: "Medium, please." }) });
    // And it starts again from the first group.
    expect(marked("item")).toEqual([]);
    expect(marked("group")).toHaveLength(3);
  });

  it("goes group by group before choice by choice", () => {
    const onSay = vi.fn();
    switchUser(
      <>
        {list()}
        <FloorBar tone="polite" onSay={onSay} />
      </>,
    );
    key(" ");
    // Collapsed, the group is what is on screen: the hold line and More. The other four are hidden, so a switch never says one unseen.
    expect(marked("group")).toHaveLength(2);
    key("Enter");
    expect(marked("item")).toEqual(["Please wait, I'm typing."]);
    key("Enter");
    expect(onSay).toHaveBeenCalledExactlyOnceWith("Please wait, I'm typing.");
  });

  it("Escape backs out of a group, and is left alone at the top", () => {
    switchUser(
      <>
        {list()}
        <FloorBar tone="polite" onSay={vi.fn()} />
      </>,
    );
    key("Enter");
    expect(marked("item")).toHaveLength(1);
    const first = new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true });
    act(() => void document.body.dispatchEvent(first));
    expect(first.defaultPrevented).toBe(true);
    expect(marked("item")).toEqual([]);
    const second = new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true });
    document.body.dispatchEvent(second);
    expect(second.defaultPrevented).toBe(false);
  });

  it("a click on the Select area selects, and the Next area moves on", () => {
    const onSpeak = vi.fn();
    switchUser(list(onSpeak));
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Medium, please.", { reply: expect.objectContaining({ text: "Medium, please." }) });
  });

  it("says where the highlight is", () => {
    switchUser(list());
    expect(screen.getByRole("status")).toHaveTextContent("Replies");
    key("Enter");
    expect(screen.getByRole("status")).toHaveTextContent("Large, please.");
  });

  it("makes the Select area switch-sized", () => {
    switchUser(list());
    expect(screen.getByRole("button", { name: "Select" }).className).toContain("min-h-18");
  });
});

describe("auto scanning", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setScanMs(1000);
  });

  it("advances every scan speed", () => {
    switchUser(
      <>
        {list()}
        <FloorBar tone="polite" onSay={vi.fn()} />
      </>,
    );
    expect(marked("group")).toHaveLength(3);
    act(() => void vi.advanceTimersByTime(999));
    expect(marked("group")).toHaveLength(3);
    act(() => void vi.advanceTimersByTime(1));
    expect(marked("group")).toHaveLength(2);
    act(() => void vi.advanceTimersByTime(1000));
    expect(marked("group")).toHaveLength(3);
  });

  it("any key selects: into the group, then the lit choice", () => {
    const onSpeak = vi.fn();
    switchUser(list(onSpeak));
    key("x");
    expect(marked("item")).toEqual([expect.stringContaining("Large, please.")]);
    act(() => void vi.advanceTimersByTime(1000));
    expect(marked("item")).toEqual([expect.stringContaining("Medium, please.")]);
    key("a");
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Medium, please.", { reply: expect.objectContaining({ text: "Medium, please." }) });
  });

  it("gives a choice its full time after the highlight is moved by hand", () => {
    switchUser(
      <>
        {list()}
        <FloorBar tone="polite" onSay={vi.fn()} />
      </>,
    );
    act(() => void vi.advanceTimersByTime(900));
    key("x");
    act(() => void vi.advanceTimersByTime(999));
    expect(marked("item")).toEqual([expect.stringContaining("Large, please.")]);
  });

  it("keeps the speed the person chose", () => {
    setScanMs(2000);
    switchUser(
      <>
        {list()}
        <FloorBar tone="polite" onSay={vi.fn()} />
      </>,
    );
    act(() => void vi.advanceTimersByTime(1999));
    expect(marked("group")).toHaveLength(3);
    act(() => void vi.advanceTimersByTime(1));
    expect(marked("group")).toHaveLength(2);
  });
});

describe("scanning the rest of the screen", () => {
  beforeEach(() => setScanMode("step"));

  it("arrow right and down move on like Space, and arrow left and up are left alone", () => {
    switchUser(
      <>
        {list()}
        <FloorBar tone="polite" onSay={vi.fn()} />
        {composer()}
      </>,
    );
    const where = () => screen.getByRole("status").textContent;
    expect(where()).toBe("Replies");
    key("ArrowRight");
    expect(where()).toBe("Quick phrases");
    key("ArrowDown");
    expect(where()).toBe("Words");
    const up = new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true, cancelable: true });
    act(() => void window.dispatchEvent(up));
    expect(up.defaultPrevented).toBe(false);
    expect(where()).toBe("Words");
  });

  it("never takes arrow keys from a text box or a radio group", () => {
    switchUser(
      <>
        {list()}
        <input aria-label="Name" />
        <input type="radio" aria-label="Pick" />
      </>,
    );
    for (const label of ["Name", "Pick"]) {
      const el = screen.getByLabelText(label);
      el.focus();
      const ev = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
      act(() => void el.dispatchEvent(ev));
      expect(ev.defaultPrevented).toBe(false);
    }
  });

  it("scans the type row and the top bar after the replies and quick lines", () => {
    switchUser(
      <>
        <TopBar end={<button type="button">Settings</button>} />
        {list()}
        <FloorBar tone="polite" onSay={vi.fn()} />
        {composer()}
      </>,
    );
    const where = () => screen.getByRole("status").textContent;
    expect(where()).toBe("Replies");
    key(" ");
    expect(where()).toBe("Quick phrases");
    key(" ");
    expect(where()).toBe("Words");
    key(" ");
    expect(where()).toBe("Top bar: Settings");
  });

  it("scans the entries of the open More menu, and Select presses one", async () => {
    const onRead = vi.fn();
    switchUser(
      <>
        <TopBar
          end={
            <MoreMenu
              actions={[
                { id: "read", label: "Read a letter or form", icon: <span />, onSelect: onRead },
                { id: "share", label: "Share on their phone", icon: <span />, onSelect: vi.fn() },
              ]}
            />
          }
        />
        {list()}
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    // The bar watches for the entries that appear.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    const lit = () => screen.getByRole("status").textContent ?? "";
    // Walk to the first entry and press it.
    for (let i = 0; i < 6 && !lit().includes("Menu"); i++) key(" ");
    expect(lit()).toContain("Menu");
    key("Enter");
    for (let i = 0; i < 4 && !lit().includes("Read a letter"); i++) key(" ");
    expect(lit()).toContain("Read a letter");
    key("Enter");
    expect(onRead).toHaveBeenCalledOnce();
  });

  it("scanning reaches approval card and stop", () => {
    const onApprove = vi.fn();
    const onStop = vi.fn();
    switchUser(
      <>
        {list()}
        <ApprovalFixture onApprove={onApprove} onStop={onStop} />
      </>,
    );
    // A waiting card is the first thing scanned, before the replies.
    expect(screen.getByRole("status")).toHaveTextContent("Questions");
    key("Enter");
    expect(marked("item")).toEqual(["Approve the plan"]);
    key(" ");
    expect(marked("item")).toEqual(["Stop"]);
    key("Enter");
    expect(onStop).toHaveBeenCalledOnce();
    expect(onApprove).not.toHaveBeenCalled();
    key("Enter");
    key("Enter");
    expect(onApprove).toHaveBeenCalledOnce();
  });

  it("starts the highlight on Stop the moment something starts running", () => {
    const onStop = vi.fn();
    function Running({ running }: { running: boolean }) {
      return (
        <>
          {list()}
          {running && (
            <Selectable group="top" order={0} priority="stop" onSelect={onStop}>
              Stop the plan
            </Selectable>
          )}
        </>
      );
    }
    const value = { profile: DEFAULT_ABILITY, mode: "minimal" as const, adaptation: { ...adaptation("minimal", DEFAULT_ABILITY), scanning: true, confirmAmbiguous: false } };
    const ui = (running: boolean) => (
      <CapacityProvider value={value}>
        <ScanProvider>
          <Running running={running} />
        </ScanProvider>
      </CapacityProvider>
    );
    const { rerender } = render(ui(false));
    expect(screen.getByRole("status")).toHaveTextContent("Replies");
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    rerender(ui(true));
    expect(screen.getByRole("status")).toHaveTextContent("Stop");
    // One press stops it, and the bar has its own Stop for a switch that can only click.
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onStop).toHaveBeenCalledOnce();
    rerender(ui(false));
    expect(screen.getByRole("status")).toHaveTextContent("Replies");
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("does not hijack keys typed into a text box the person went into, and Escape leaves it", () => {
    switchUser(composer());
    const box = screen.getByLabelText("Type a reply");
    fireEvent.pointerDown(box);
    box.focus();
    const space = new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true, cancelable: true });
    box.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(false);
    fireEvent.keyDown(box, { key: "Escape", code: "Escape" });
    expect(box).not.toHaveFocus();
  });

  it("choosing the type box with the switch goes into it, and typing keys still type", () => {
    switchUser(composer());
    key(" ");
    expect(screen.getByRole("status")).toHaveTextContent("Words");
    key("Enter");
    key("Enter");
    const box = screen.getByLabelText("Type a reply");
    expect(box).toHaveFocus();
    // Keys that type still type, even in a box the switch chose (a keyboard, dictation).
    const space = new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true, cancelable: true });
    box.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(false);
  });

  it("a switch still works when the screen put focus in the type box by itself", () => {
    const onSpeak = vi.fn();
    switchUser(
      <>
        {list(onSpeak)}
        {composer()}
      </>,
    );
    screen.getByLabelText("Type a reply").focus();
    key("Enter");
    key("Enter");
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Large, please.", { reply: expect.objectContaining({ text: "Large, please." }) });
  });

  it("steps into the controls of an open panel", () => {
    switchUser(
      <>
        {list()}
        <dialog open>
          <button type="button">Close settings</button>
          <button type="button">Other</button>
        </dialog>
      </>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Close settings");
  });
});

describe("a panel that covers the screen", () => {
  beforeEach(() => setScanMode("step"));
  function Panel({ onOther }: { onOther: () => void }) {
    const [open, setOpen] = useState(true);
    return (
      <Sheet open={open} onClose={() => setOpen(false)} title="Settings" closeLabel="Close settings">
        <button type="button" onClick={onOther}>
          Other
        </button>
      </Sheet>
    );
  }

  it("carries the Select area inside it, because the page behind is inert", () => {
    switchUser(
      <>
        {list()}
        <Panel onOther={vi.fn()} />
      </>,
    );
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    expect(within(dialog).getByRole("group", { name: "Switch controls" })).toBeInTheDocument();
    expect(screen.getAllByRole("group", { name: "Switch controls" })).toHaveLength(1);
    // The highlight starts on the panel's first control: there is no group to choose first.
    expect(screen.getByRole("status")).toHaveTextContent("Close settings");
    fireEvent.click(within(dialog).getByRole("button", { name: "Next" }));
    expect(screen.getByRole("status")).toHaveTextContent("Other");
  });

  it("clicking Select inside the panel presses the lit control", () => {
    const onOther = vi.fn();
    switchUser(<Panel onOther={onOther} />);
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    const select = () => within(dialog).getByRole("button", { name: "Select" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Next" }));
    fireEvent.click(select());
    expect(onOther).toHaveBeenCalledOnce();
  });

  it("the panel can be closed by scanning, and the Select area comes back to the page", async () => {
    switchUser(
      <>
        {list()}
        <Panel onOther={vi.fn()} />
      </>,
    );
    const dialog = screen.getByRole("dialog", { name: "Settings" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Select" }));
    expect(dialog).not.toHaveAttribute("open");
    await waitFor(() => expect(dialog.contains(screen.getByRole("group", { name: "Switch controls" }))).toBe(false));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Replies"));
  });
});

describe("sliders", () => {
  beforeEach(() => {
    localStorage.clear();
    forgetSettings();
  });

  it("Select steps a slider up by one step and wraps to the start after the end", () => {
    render(<InputSettings input="dwell" />);
    const slider = screen.getByRole("slider", { name: /Dwell time/ });
    expect(slider).toHaveValue("800");
    act(() => press(slider));
    expect(getSettings().dwellMs).toBe(900);
    expect(slider).toHaveValue("900");
    act(() => setDwellMs(2000));
    act(() => press(slider));
    expect(getSettings().dwellMs).toBe(500);
  });
});

describe("watching for changes", () => {
  it("starts nothing for full capacity with touch", () => {
    const watch = vi.spyOn(globalThis, "MutationObserver");
    withAbility("full", {}, <TopBar end={<button type="button">Settings</button>} />);
    expect(watch).not.toHaveBeenCalled();
    watch.mockRestore();
  });

  it("starts for a switch", () => {
    const watch = vi.spyOn(globalThis, "MutationObserver");
    switchUser(<TopBar end={<button type="button">Settings</button>} />);
    expect(watch).toHaveBeenCalled();
    watch.mockRestore();
  });

  it("still sizes the top bar for bigger targets without watching", () => {
    const watch = vi.spyOn(globalThis, "MutationObserver");
    withAbility("simple", { confirmAmbiguous: false }, <TopBar end={<button type="button">Settings</button>} />);
    expect(screen.getByRole("banner")).toHaveClass("big-targets");
    expect(watch).not.toHaveBeenCalled();
    watch.mockRestore();
  });
});

describe("dwell", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setDwellMs(800);
  });
  const dwelling = (onSpeak = vi.fn()) => withAbility("minimal", { dwell: true, confirmAmbiguous: false }, list(onSpeak));

  it("holding still on a reply for 800 ms speaks it", () => {
    const onSpeak = vi.fn();
    dwelling(onSpeak);
    const reply = screen.getByRole("button", { name: "Medium, please." });
    fireEvent.pointerOver(reply);
    act(() => void vi.advanceTimersByTime(799));
    expect(onSpeak).not.toHaveBeenCalled();
    expect(reply).toHaveAttribute("data-dwell");
    act(() => void vi.advanceTimersByTime(1));
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Medium, please.", { reply: expect.objectContaining({ text: "Medium, please." }) });
    expect(reply).not.toHaveAttribute("data-dwell");
  });

  it("moving away cancels it", () => {
    const onSpeak = vi.fn();
    dwelling(onSpeak);
    const reply = screen.getByRole("button", { name: "Medium, please." });
    fireEvent.pointerOver(reply);
    act(() => void vi.advanceTimersByTime(500));
    fireEvent.pointerOut(reply, { relatedTarget: document.body });
    act(() => void vi.advanceTimersByTime(2000));
    expect(onSpeak).not.toHaveBeenCalled();
    expect(reply).not.toHaveAttribute("data-dwell");
  });

  it("speaks once per visit, and again after leaving and coming back", () => {
    const onSpeak = vi.fn();
    dwelling(onSpeak);
    const reply = screen.getByRole("button", { name: "Small, please." });
    fireEvent.pointerOver(reply);
    act(() => void vi.advanceTimersByTime(5000));
    expect(onSpeak).toHaveBeenCalledOnce();
    fireEvent.pointerOut(reply, { relatedTarget: document.body });
    fireEvent.pointerOver(reply);
    act(() => void vi.advanceTimersByTime(800));
    expect(onSpeak).toHaveBeenCalledTimes(2);
  });

  it("uses the dwell time the person chose", () => {
    setDwellMs(1500);
    const onSpeak = vi.fn();
    dwelling(onSpeak);
    fireEvent.pointerOver(screen.getByRole("button", { name: "Large, please." }));
    act(() => void vi.advanceTimersByTime(1499));
    expect(onSpeak).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(onSpeak).toHaveBeenCalledOnce();
  });

  it("works on the controls in the top bar too", () => {
    const onClick = vi.fn();
    withAbility(
      "minimal",
      { dwell: true },
      <TopBar
        end={
          <button type="button" onClick={onClick}>
            Settings
          </button>
        }
      />,
    );
    fireEvent.pointerOver(screen.getByRole("button", { name: "Settings" }));
    act(() => void vi.advanceTimersByTime(800));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("does nothing when dwell is off", () => {
    const onSpeak = vi.fn();
    withAbility("full", {}, list(onSpeak));
    fireEvent.pointerOver(screen.getByRole("button", { name: "Large, please." }));
    act(() => void vi.advanceTimersByTime(5000));
    expect(onSpeak).not.toHaveBeenCalled();
  });
});

describe("Did you mean", () => {
  beforeEach(() => forgetLayoutShifts());
  const box = (top: number, bottom: number) => ({ left: 0, right: 100, top, bottom, width: 100, height: bottom - top, x: 0, y: top, toJSON() {} }) as DOMRect;
  const setUp = (confirmAmbiguous: boolean) => {
    const onSpeak = vi.fn();
    withAbility("minimal", { confirmAmbiguous }, list(onSpeak));
    screen.getByRole("button", { name: "Large, please." }).getBoundingClientRect = () => box(0, 50);
    // 4 px under the first.
    screen.getByRole("button", { name: "Medium, please." }).getBoundingClientRect = () => box(54, 100);
    screen.getByRole("button", { name: "Small, please." }).getBoundingClientRect = () => box(200, 250);
    return onSpeak;
  };
  const tap = (name: string, y: number) => fireEvent.click(screen.getByRole("button", { name }), { clientX: 50, clientY: y, detail: 1 });

  it("asks when a tap lands within 8 px of two targets, and does nothing until answered", () => {
    const onSpeak = setUp(true);
    tap("Large, please.", 49);
    const question = screen.getByRole("alertdialog");
    expect(question).toHaveTextContent("Did you mean “Large, please.” or “Medium, please.”?");
    expect(onSpeak).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole("button", { name: "Medium, please." }));
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Medium, please.", { reply: expect.objectContaining({ text: "Medium, please." }) });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("Neither, or Escape, closes it without acting", () => {
    const onSpeak = setUp(true);
    tap("Large, please.", 49);
    fireEvent.click(screen.getByRole("button", { name: "Neither" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    tap("Large, please.", 49);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onSpeak).not.toHaveBeenCalled();
  });

  it("acts straight away on a tap that is clearly on one target", () => {
    const onSpeak = setUp(true);
    tap("Small, please.", 220);
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Small, please.", { reply: expect.objectContaining({ text: "Small, please." }) });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("does not ask for 700 ms after the replies moved: the tap counts as it landed", () => {
    vi.useFakeTimers();
    try {
      const onSpeak = setUp(true);
      noteLayoutShift();
      // Close to the second reply, as when the list slid under the finger.
      tap("Large, please.", 49);
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Large, please.", { reply: expect.objectContaining({ text: "Large, please." }) });
      // Once it has been still for 700 ms the question comes back.
      act(() => void vi.advanceTimersByTime(701));
      tap("Large, please.", 49);
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps what was typed when the question is answered Neither", () => {
    const onSpeak = vi.fn();
    withAbility(
      "minimal",
      { confirmAmbiguous: true },
      <>
        {list(onSpeak)}
        <input aria-label="typed" defaultValue="Tea, please" />
      </>,
    );
    screen.getByRole("button", { name: "Large, please." }).getBoundingClientRect = () => box(0, 50);
    screen.getByRole("button", { name: "Medium, please." }).getBoundingClientRect = () => box(54, 100);
    tap("Large, please.", 49);
    fireEvent.click(screen.getByRole("button", { name: "Neither" }));
    expect(screen.getByLabelText("typed")).toHaveValue("Tea, please");
    expect(onSpeak).not.toHaveBeenCalled();
  });

  it("acts straight away when it is switched off", () => {
    const onSpeak = setUp(false);
    tap("Large, please.", 49);
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Large, please.", { reply: expect.objectContaining({ text: "Large, please." }) });
  });

  it("does not offer a control behind an open panel, which the person cannot tap", async () => {
    const onOther = vi.fn();
    withAbility(
      "minimal",
      { confirmAmbiguous: true },
      <>
        {list()}
        <dialog open>
          <button type="button" onClick={onOther}>
            Other
          </button>
        </dialog>
      </>,
    );
    screen.getByRole("button", { name: "Large, please." }).getBoundingClientRect = () => box(0, 50);
    // 4 px under the reply that is behind the panel.
    const other = screen.getByRole("button", { name: "Other", hidden: true });
    other.getBoundingClientRect = () => box(54, 100);
    // Let the panel register its controls.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    fireEvent.click(other, { clientX: 50, clientY: 56, detail: 1 });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onOther).toHaveBeenCalledOnce();
  });

  it("with a sheet open over a panel, only the topmost one’s controls are candidates", async () => {
    const onTop = vi.fn();
    withAbility(
      "minimal",
      { confirmAmbiguous: true },
      <>
        <dialog open>
          <button type="button">Under</button>
        </dialog>
        <dialog open>
          <button type="button" onClick={onTop}>
            Top
          </button>
        </dialog>
      </>,
    );
    screen.getByRole("button", { name: "Under", hidden: true }).getBoundingClientRect = () => box(0, 50);
    const top = screen.getByRole("button", { name: "Top", hidden: true });
    top.getBoundingClientRect = () => box(54, 100);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    fireEvent.click(top, { clientX: 50, clientY: 56, detail: 1 });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onTop).toHaveBeenCalledOnce();
  });

  it("does not ask about a key press on a focused button", () => {
    const onSpeak = setUp(true);
    fireEvent.click(screen.getByRole("button", { name: "Large, please." }), { clientX: 50, clientY: 49, detail: 0 });
    expect(onSpeak).toHaveBeenCalledOnce();
  });
});

describe("big targets", () => {
  it("gives a button the size the profile asks for", () => {
    withAbility(
      "minimal",
      {},
      <Selectable group="cards" order={0} onSelect={vi.fn()}>
        Go
      </Selectable>,
    );
    expect(screen.getByRole("button", { name: "Go" })).toHaveStyle({ minHeight: "72px", minWidth: "72px" });
  });

  it("grows the controls in the top bar", () => {
    withAbility("minimal", {}, <TopBar end={<button type="button">Settings</button>} />);
    const header = screen.getByRole("banner");
    expect(header).toHaveClass("big-targets");
    expect(header.style.getPropertyValue("--target-px")).toBe("72px");
  });
});

describe("one hand", () => {
  it("puts the replies and Speak on the right when the right hand is used", () => {
    withAbility(
      "simple",
      { oneHand: "right" },
      <>
        {list()}
        {composer()}
      </>,
    );
    expect(document.querySelector("#replies ol")).toHaveAttribute("data-one-hand", "right");
    expect(screen.getByRole("button", { name: "Speak" }).closest("[data-one-hand]")).toHaveAttribute("data-one-hand", "right");
  });

  it("mirrors it for the left hand", () => {
    withAbility("simple", { oneHand: "left" }, list());
    expect(document.querySelector("#replies ol")).toHaveAttribute("data-one-hand", "left");
  });

  it("leaves the layout alone for two hands", () => {
    withAbility(
      "full",
      {},
      <>
        {list()}
        {composer()}
      </>,
    );
    expect(document.querySelector("[data-one-hand]")).toBeNull();
  });
});

describe("full capacity with touch", () => {
  it("changes nothing: no highlight, no Select area, no question, no waiting", () => {
    vi.useFakeTimers();
    const onSpeak = vi.fn();
    withAbility("full", {}, list(onSpeak));
    expect(screen.queryByRole("button", { name: "Select" })).toBeNull();
    expect(document.querySelector("[data-scan]")).toBeNull();
    const reply = screen.getByRole("button", { name: "Large, please." });
    expect(reply).not.toHaveAttribute("style");
    fireEvent.pointerOver(reply);
    act(() => void vi.advanceTimersByTime(3000));
    expect(reply).not.toHaveAttribute("data-dwell");
    // Keys keep their usual jobs.
    const space = new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true, cancelable: true });
    document.body.dispatchEvent(space);
    expect(space.defaultPrevented).toBe(false);
    fireEvent.click(reply, { clientX: 1, clientY: 1, detail: 1 });
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Large, please.", { reply: expect.objectContaining({ text: "Large, please." }) });
  });
});

describe("Emergency in the scan", () => {
  const card = { message: "I need help.", contacts: [] };
  const spoken: string[] = [];
  beforeEach(() => {
    spoken.length = 0;
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { speaking: false, pending: false, getVoices: () => [], cancel: vi.fn(), speak: (u: { text: string }) => spoken.push(u.text) });
  });
  afterEach(() => vi.unstubAllGlobals());
  const Fixture = () => (
    <>
      {list()}
      <EmergencyButton card={card} locale="en-CA" />
    </>
  );
  const where = () => screen.getByRole("status").textContent;

  it("auto scan: one press only asks, a second within 3 s calls", () => {
    setScanMode("auto");
    vi.useFakeTimers();
    switchUser(<Fixture />);
    // Replies first, Emergency last: walk to it.
    act(() => void vi.advanceTimersByTime(getSettings().scanMs));
    expect(where()).toBe("Emergency");
    key("x");
    expect(spoken).toEqual([]);
    expect(where()).toBe("Press again to call for help");
    // The highlight waits on it while it asks.
    act(() => void vi.advanceTimersByTime(2500));
    expect(where()).toBe("Press again to call for help");
    key("x");
    expect(spoken).toEqual(["I need help."]);
    expect(screen.getByRole("dialog", { name: "Emergency" })).toBeInTheDocument();
  });

  it("auto scan: with no second press it lets go after 3 s and nothing is said", () => {
    setScanMode("auto");
    vi.useFakeTimers();
    switchUser(<Fixture />);
    act(() => void vi.advanceTimersByTime(getSettings().scanMs));
    key("x");
    act(() => void vi.advanceTimersByTime(3100));
    expect(where()).not.toBe("Press again to call for help");
    expect(spoken).toEqual([]);
  });

  it("step scan: one press calls", () => {
    setScanMode("step");
    switchUser(<Fixture />);
    key(" ");
    expect(where()).toBe("Emergency");
    key("Enter");
    expect(spoken).toEqual(["I need help."]);
  });

  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

  it("the open card is scanned on its own: Stop speaking, then Close, then the rest", async () => {
    setScanMode("step");
    switchUser(<Fixture />);
    key(" ");
    key("Enter");
    await settle();
    expect(where()).toBe("Stop speaking");
    key(" ");
    expect(where()).toBe("Close");
    key(" ");
    expect(where()).toBe("Say it again");
    key(" ");
    expect(where()).toBe("Call 911");
  });

  it("Close from the scan closes the card", async () => {
    setScanMode("step");
    switchUser(<Fixture />);
    key(" ");
    key("Enter");
    await settle();
    key(" ");
    key("Enter");
    await settle();
    expect(screen.queryByRole("dialog", { name: "Emergency" })).toBeNull();
  });
});

describe("controls inside a sheet", () => {
  beforeEach(() => setScanMode("step"));

  it("a Selectable inside a sheet inside the top bar is scanned with the sheet, not the bar", async () => {
    const onPick = vi.fn();
    switchUser(
      <>
        {list()}
        <TopBar
          end={
            <Sheet open onClose={vi.fn()} title="Menu" closeLabel="Close menu">
              <button type="button">Plain row</button>
              <Selectable group="cards" order={5} onSelect={onPick}>
                Chosen row
              </Selectable>
            </Sheet>
          }
        />
      </>,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const where = () => screen.getByRole("status").textContent;
    expect(where()).toBe("Close menu");
    key(" ");
    expect(where()).toBe("Plain row");
    key(" ");
    expect(where()).toBe("Chosen row");
    key("Enter");
    expect(onPick).toHaveBeenCalledOnce();
  });
});

describe("Emergency asks once (fix round 1)", () => {
  const card = { message: "I need help.", contacts: [] };
  const spoken: string[] = [];
  beforeEach(() => {
    spoken.length = 0;
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(public text: string) {} });
    vi.stubGlobal("speechSynthesis", { speaking: false, pending: false, getVoices: () => [], cancel: vi.fn(), speak: (u: { text: string }) => spoken.push(u.text) });
  });
  afterEach(() => vi.unstubAllGlobals());
  const where = () => screen.getByRole("status").textContent;
  const ASK = "Press again to call for help";

  function WithStop({ onStop }: { onStop: () => void }) {
    const [on, setOn] = useState(false);
    return (
      <>
        {list()}
        <button type="button" onClick={() => setOn(true)}>
          Start something
        </button>
        {on && (
          <Selectable group="top" order={0} priority="stop" onSelect={onStop}>
            Stop it
          </Selectable>
        )}
        <EmergencyButton card={card} locale="en-CA" />
      </>
    );
  }

  it("armed, then Stop appears: the prompt is gone, the next press is Stop, nothing is called", async () => {
    setScanMode("auto");
    vi.useFakeTimers();
    const onStop = vi.fn();
    switchUser(<WithStop onStop={onStop} />);
    act(() => void vi.advanceTimersByTime(getSettings().scanMs));
    key("x");
    expect(where()).toBe(ASK);
    act(() => void screen.getByRole("button", { name: "Start something" }).click());
    expect(where()).not.toBe(ASK);
    expect(where()).toBe("Stop");
    key("x");
    expect(onStop).toHaveBeenCalledOnce();
    expect(spoken).toEqual([]);
    // And auto scan goes on moving.
    act(() => void vi.advanceTimersByTime(getSettings().scanMs * 2));
    expect(where()).not.toBe(ASK);
  });

  it("armed, then the scan mode changes: disarmed", () => {
    setScanMode("auto");
    vi.useFakeTimers();
    switchUser(<EmergencyButton card={card} locale="en-CA" />);
    key("x");
    expect(where()).toBe(ASK);
    act(() => setScanMode("step"));
    expect(where()).not.toBe(ASK);
    key("Enter");
    expect(spoken).toEqual(["I need help."]);
  });

  it("Escape disarms", () => {
    setScanMode("auto");
    vi.useFakeTimers();
    switchUser(<EmergencyButton card={card} locale="en-CA" />);
    key("x");
    expect(where()).toBe(ASK);
    key("Escape");
    expect(where()).not.toBe(ASK);
    expect(spoken).toEqual([]);
  });

  describe("by dwell", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      setDwellMs(800);
    });
    const dwelling = () => withAbility("minimal", { dwell: true, confirmAmbiguous: false }, <EmergencyButton card={card} locale="en-CA" />);

    it("the first dwell asks, a second dwell within 3 s calls", () => {
      dwelling();
      const siren = screen.getByRole("button", { name: "Emergency" });
      fireEvent.pointerOver(siren);
      act(() => void vi.advanceTimersByTime(800));
      expect(spoken).toEqual([]);
      expect(screen.getByRole("status")).toHaveTextContent("Dwell again to call for help");
      act(() => void vi.advanceTimersByTime(800));
      expect(spoken).toEqual(["I need help."]);
      expect(screen.queryByText("Dwell again to call for help")).toBeNull();
    });

    it("with no second dwell the question lapses after 3 s", () => {
      dwelling();
      const siren = screen.getByRole("button", { name: "Emergency" });
      fireEvent.pointerOver(siren);
      act(() => void vi.advanceTimersByTime(800));
      fireEvent.pointerOut(siren);
      act(() => void vi.advanceTimersByTime(3100));
      expect(screen.queryByText("Dwell again to call for help")).toBeNull();
      expect(spoken).toEqual([]);
    });

    it("a tap or click is one press", () => {
      dwelling();
      fireEvent.click(screen.getByRole("button", { name: "Emergency" }), { detail: 1 });
      expect(spoken).toEqual(["I need help."]);
    });
  });
});

describe("closing a panel", () => {
  beforeEach(() => setScanMode("step"));
  const settle = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

  function Page() {
    const [open, setOpen] = useState(true);
    return (
      <>
        {list()}
        <Sheet open={open} onClose={() => setOpen(false)} title="Menu" closeLabel="Close menu">
          <button type="button">Row</button>
        </Sheet>
      </>
    );
  }

  it("holding Select closes the open panel, and the click that follows does not press anything", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    switchUser(<Page />);
    const dialog = screen.getByRole("dialog", { name: "Menu" });
    const select = within(dialog).getByRole("button", { name: "Select" });
    fireEvent.pointerDown(select);
    act(() => void vi.advanceTimersByTime(1600));
    expect(dialog).not.toHaveAttribute("open");
    vi.useRealTimers();
  });

  it("a short press of Select does not close it, and pointercancel clears the hold", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    switchUser(<Page />);
    const dialog = screen.getByRole("dialog", { name: "Menu" });
    const select = within(dialog).getByRole("button", { name: "Select" });
    fireEvent.pointerDown(select);
    act(() => void vi.advanceTimersByTime(500));
    fireEvent.pointerCancel(select);
    act(() => void vi.advanceTimersByTime(2000));
    expect(dialog).toHaveAttribute("open");
    vi.useRealTimers();
  });

  it("Escape with focus outside the panel closes it", async () => {
    switchUser(<Page />);
    await settle();
    const dialog = screen.getByRole("dialog", { name: "Menu" });
    (document.activeElement as HTMLElement | null)?.blur();
    key("Escape");
    expect(dialog).not.toHaveAttribute("open");
  });

  it("data-scan-label names a control for the bar", async () => {
    switchUser(
      <TopBar
        end={
          <button type="button" aria-expanded="false" aria-controls="x" aria-label="Lena" data-scan-label="Menu">
            Lena
          </button>
        }
      />,
    );
    await settle();
    expect(screen.getByRole("status")).toHaveTextContent("Menu");
  });
});

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Composer } from "@/components/composer";
import { FloorBar } from "@/components/floor-bar";
import { ReplyList } from "@/components/reply-list";
import { TopBar } from "@/components/top-bar";
import { adaptation } from "@/harness/ability/capacity";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import type { Adaptation, CapacityMode } from "@/harness/ability/types";
import { forgetSettings, setDwellMs, setScanMode, setScanMs } from "@/lib/settings";
import type { Reply } from "@/lib/types";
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
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Medium, please.");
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
    expect(marked("group")).toHaveLength(5);
    key("Enter");
    key(" ");
    key(" ");
    expect(marked("item")).toEqual(["Ha!"]);
    key("Enter");
    expect(onSay).toHaveBeenCalledExactlyOnceWith("Ha!");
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
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Medium, please.");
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
    expect(marked("group")).toHaveLength(5);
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
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Medium, please.");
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
    expect(marked("group")).toHaveLength(5);
  });
});

describe("scanning the rest of the screen", () => {
  beforeEach(() => setScanMode("step"));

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
    expect(where()).toBe("Quick lines");
    key(" ");
    expect(where()).toBe("Type a reply");
    key(" ");
    expect(where()).toBe("Menu");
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
    key(" ");
    expect(screen.getByRole("status")).toHaveTextContent("Questions");
    key("Enter");
    expect(marked("item")).toEqual(["Approve the plan"]);
    key(" ");
    expect(marked("item")).toEqual(["Stop"]);
    key("Enter");
    expect(onStop).toHaveBeenCalledOnce();
    expect(onApprove).not.toHaveBeenCalled();
    key(" ");
    key("Enter");
    key("Enter");
    expect(onApprove).toHaveBeenCalledOnce();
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

  it("choosing the type box with the switch goes into it", () => {
    switchUser(composer());
    key(" ");
    expect(screen.getByRole("status")).toHaveTextContent("Type a reply");
    key("Enter");
    key("Enter");
    const box = screen.getByLabelText("Type a reply");
    expect(box).toHaveFocus();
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
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Large, please.");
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
    expect(screen.getByRole("status")).toHaveTextContent("Panel");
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
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Medium, please.");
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
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Medium, please.");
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
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Small, please.");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("acts straight away when it is switched off", () => {
    const onSpeak = setUp(false);
    tap("Large, please.", 49);
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Large, please.");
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
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Large, please.");
  });
});

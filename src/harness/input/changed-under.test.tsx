import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReplyList } from "@/components/reply-list";
import { adaptation } from "@/harness/ability/capacity";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { forgetSettings, setScanMode } from "@/lib/settings";
import type { Reply } from "@/lib/types";
import { Selectable } from "./selectable";
import { CHANGED_UNDER_MS, ScanProvider } from "./use-scanning";

const reply = (text: string): Reply => ({ text, noteIds: [], source: "model" });
const value = { profile: DEFAULT_ABILITY, mode: "minimal" as const, adaptation: { ...adaptation("minimal", DEFAULT_ABILITY), scanning: true, confirmAmbiguous: false } };
const tree = (ui: React.ReactNode) => (
  <CapacityProvider value={value}>
    <ScanProvider>{ui}</ScanProvider>
  </CapacityProvider>
);
const key = (k: string) => fireEvent.keyDown(document.body, { key: k, code: k === " " ? "Space" : k });
const where = () => document.querySelector('[aria-label="Switch controls"] [role=status]')?.textContent ?? "";
const list = (replies: Reply[], onSpeak = vi.fn()) => <ReplyList replies={replies} speaking={null} status="ready" onSpeak={onSpeak} onStop={vi.fn()} />;

beforeEach(() => {
  localStorage.clear();
  forgetSettings();
  setScanMode("step");
});
afterEach(() => {
  vi.useRealTimers();
  forgetSettings();
});

describe("the reply under the highlight", () => {
  it("is held while the highlight is in Replies: new replies wait, then show when it moves on", () => {
    const onSpeak = vi.fn();
    const { rerender } = render(
      tree(
        <>
          {list([reply("Yes."), reply("No.")], onSpeak)}
          <Selectable group="floor" order={0}>
            Wait
          </Selectable>
        </>,
      ),
    );
    expect(where()).toBe("Replies");
    key("Enter");
    expect(where()).toBe("Yes.");
    rerender(
      tree(
        <>
          {list([reply("Maybe."), reply("Later."), reply("Sure.")], onSpeak)}
          <Selectable group="floor" order={0}>
            Wait
          </Selectable>
        </>,
      ),
    );
    expect(screen.getByRole("button", { name: "Yes." })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Maybe." })).toBeNull();
    key("Enter");
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Yes.", { reply: expect.objectContaining({ text: "Yes." }) });
    key(" ");
    // The highlight left Replies: the new ones are shown.
    expect(screen.getByRole("button", { name: "Maybe." })).toBeInTheDocument();
  });
});

describe("a choice that changes under the highlight anyway", () => {
  it("a select inside 700 ms speaks nothing, the status line says what is lit now, and a later select works", () => {
    vi.useFakeTimers();
    const onOld = vi.fn();
    const onNew = vi.fn();
    const ui = (label: string, on: () => void) =>
      tree(
        <>
          <Selectable group="replies" order={0} onSelect={on}>
            {label}
          </Selectable>
          <Selectable group="replies" order={1}>
            Other
          </Selectable>
        </>,
      );
    const { rerender } = render(ui("Old reply", onOld));
    key("Enter");
    expect(where()).toBe("Old reply");
    // A reply streams in and replaces the lit one.
    rerender(
      tree(
        <>
          <Selectable key="new" group="replies" order={0} onSelect={onNew}>
            New reply
          </Selectable>
          <Selectable group="replies" order={1}>
            Other
          </Selectable>
        </>,
      ),
    );
    expect(where()).toBe("New reply");
    act(() => void vi.advanceTimersByTime(CHANGED_UNDER_MS - 100));
    key("Enter");
    expect(onOld).not.toHaveBeenCalled();
    expect(onNew).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(200));
    key("Enter");
    expect(onNew).toHaveBeenCalledOnce();
  });
});

describe("a held reply keeps what it was", () => {
  it("is spoken with its own Reply (and its source), though the list has moved on", () => {
    const onSpeak = vi.fn();
    const ai: Reply = { text: "Yes.", noteIds: [], source: "model" };
    const { rerender } = render(tree(list([ai, reply("No.")], onSpeak)));
    key("Enter");
    rerender(tree(list([reply("Maybe.")], onSpeak)));
    key("Enter");
    expect(onSpeak).toHaveBeenCalledExactlyOnceWith("Yes.", { reply: ai });
  });
});

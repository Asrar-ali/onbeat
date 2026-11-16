// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Composer } from "./composer";

afterEach(cleanup);
const base = { onChange: () => {}, onSpeak: () => {}, onFocusReplies: () => {} };
const chip = <button type="button">water</button>;

describe("Composer with suggestions", () => {
  it("hides the chips while an input method is composing", () => {
    render(<Composer {...base} value="w" predictions={chip} />);
    expect(screen.getByRole("button", { name: "water" })).toBeTruthy();
    const box = screen.getByRole("textbox");
    fireEvent.compositionStart(box);
    expect(screen.queryByRole("button", { name: "water" })).toBeNull();
    fireEvent.compositionEnd(box);
    expect(screen.getByRole("button", { name: "water" })).toBeTruthy();
  });
  it("reports the caret with the text", () => {
    const onCaret = vi.fn();
    render(<Composer {...base} value="I wa then" onCaret={onCaret} />);
    const box = screen.getByRole("textbox") as HTMLTextAreaElement;
    box.setSelectionRange(4, 4);
    fireEvent.select(box);
    expect(onCaret).toHaveBeenLastCalledWith(4, "I wa then");
  });
  it("moves the caret where it is told after the text changed", () => {
    const { rerender } = render(<Composer {...base} value="I wa then" />);
    rerender(<Composer {...base} value="I water then" caretTo={{ at: 8 }} />);
    const box = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect([box.selectionStart, box.selectionEnd]).toEqual([8, 8]);
  });
  it("shows a row of its own height only while there is something to suggest (an empty one is kept, unseen, for a box in use)", () => {
    const { container, rerender } = render(<Composer {...base} value="" predictions={null} />);
    expect(container.querySelector(".min-h-12.items-center.flex")).toBeNull();
    rerender(<Composer {...base} value="w" predictions={chip} />);
    expect(container.querySelector(".min-h-12.items-center.flex")).not.toBeNull();
  });
  it("has no row when suggestions are off", () => {
    const { container } = render(<Composer {...base} value="w" />);
    expect(container.querySelector(".min-h-12.items-center")).toBeNull();
  });
});

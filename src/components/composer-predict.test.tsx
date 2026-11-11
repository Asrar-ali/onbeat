// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Composer } from "./composer";

afterEach(cleanup);
const base = { onChange: () => {}, onSpeak: () => {}, onFocusReplies: () => {} };

describe("Composer with suggestions", () => {
  it("keeps the row while an input method is composing, with the chips hidden", () => {
    render(<Composer {...base} value="" predictions={<button type="button">water</button>} />);
    const box = screen.getByRole("textbox");
    fireEvent.focus(box);
    expect(screen.getByRole("button", { name: "water" })).toBeTruthy();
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
  it("holds a row of its own height once the box is in use, and not before", () => {
    const { container } = render(<Composer {...base} value="" predictions={null} />);
    expect(container.querySelector(".min-h-12.items-center")).toBeNull();
    fireEvent.focus(screen.getByRole("textbox"));
    expect(container.querySelector(".min-h-12.items-center")).not.toBeNull();
  });
  it("shows no row without suggestions switched on", () => {
    const { container } = render(<Composer {...base} value="" />);
    expect(container.querySelector(".min-h-12.items-center")).toBeNull();
  });
});

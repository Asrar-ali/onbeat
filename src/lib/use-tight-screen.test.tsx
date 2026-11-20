import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useTightScreen } from "./use-tight-screen";

const setWindow = (height: number, rootPx: number) => {
  Object.defineProperty(window, "innerHeight", { value: height, configurable: true });
  document.documentElement.style.fontSize = `${rootPx}px`;
};

afterEach(() => {
  document.documentElement.style.fontSize = "";
});

describe("useTightScreen", () => {
  it("is not tight on a tall phone at the usual text size", () => {
    setWindow(844, 16);
    renderHook(() => useTightScreen());
    expect(document.documentElement).not.toHaveAttribute("data-tight");
    expect(document.documentElement).not.toHaveAttribute("data-large-text");
  });

  it("is tight when the window is short (a small phone, or the keyboard up)", () => {
    setWindow(480, 16);
    renderHook(() => useTightScreen());
    expect(document.documentElement).toHaveAttribute("data-tight");
  });

  it("is tight, and large text, on a tall phone once the text is 150% or 200%", () => {
    setWindow(844, 24);
    const first = renderHook(() => useTightScreen());
    expect(document.documentElement).toHaveAttribute("data-tight");
    expect(document.documentElement).toHaveAttribute("data-large-text");
    first.unmount();
    setWindow(844, 32);
    renderHook(() => useTightScreen());
    expect(document.documentElement).toHaveAttribute("data-large-text");
  });

  it("is cramped only with large text on a screen shorter than 36 of its rems", () => {
    setWindow(844, 16);
    const normal = renderHook(() => useTightScreen());
    expect(document.documentElement).not.toHaveAttribute("data-cramped");
    normal.unmount();
    setWindow(844, 24);
    const medium = renderHook(() => useTightScreen());
    expect(document.documentElement).toHaveAttribute("data-cramped");
    medium.unmount();
    setWindow(1100, 24);
    renderHook(() => useTightScreen());
    expect(document.documentElement).not.toHaveAttribute("data-cramped");
  });

  it("clears the marks when the screen goes away", () => {
    setWindow(480, 32);
    renderHook(() => useTightScreen()).unmount();
    expect(document.documentElement).not.toHaveAttribute("data-tight");
    expect(document.documentElement).not.toHaveAttribute("data-large-text");
  });
});

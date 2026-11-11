// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getPredictOn, resetPredictSetting } from "@/lib/predict/setting";
import { PredictSetting } from "./predict-setting";
import { PredictionStrip } from "./prediction-strip";

afterEach(cleanup);

describe("PredictionStrip", () => {
  it("shows nothing without suggestions", () => {
    const { container } = render(<PredictionStrip chips={[]} onPick={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("is a named group of buttons, each picking its word", () => {
    const onPick = vi.fn();
    render(<PredictionStrip chips={[{ word: "water" }, { word: "want" }]} onPick={onPick} />);
    expect(screen.getByRole("group", { name: "Word suggestions" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add want" }));
    expect(onPick).toHaveBeenCalledWith("want");
  });
  it("does not take the cursor out of the type box", () => {
    render(<PredictionStrip chips={[{ word: "water" }]} onPick={() => {}} />);
    expect(fireEvent.mouseDown(screen.getByRole("button", { name: "Add water" }))).toBe(false);
  });
});

describe("PredictSetting", () => {
  beforeEach(() => {
    localStorage.clear();
    resetPredictSetting();
  });
  it("is on until turned off, and the choice is kept", () => {
    render(<PredictSetting />);
    const box = screen.getByRole("checkbox", { name: "Word suggestions while typing" }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    expect(box.checked).toBe(false);
    expect(localStorage.getItem("onbeat:predict")).toBe("off");
    resetPredictSetting();
    expect(getPredictOn()).toBe(false);
  });
});

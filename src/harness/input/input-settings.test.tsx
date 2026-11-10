// This file tests the real defaults, including the pause after a select.
(globalThis as { realSelectPause?: boolean }).realSelectPause = true;
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { forgetSettings, getSettings, setDwellMs, setLongPressMs, setScanMs, setSelectDebounceMs } from "@/lib/settings";
import { InputSettings } from "./input-settings";

beforeEach(() => {
  localStorage.clear();
  forgetSettings();
});

describe("scan and dwell settings", () => {
  it("start at 1.5 s per choice, one press at a time off, and 0.8 s of dwell", () => {
    expect(getSettings()).toMatchObject({ scanMode: "auto", scanMs: 1500, dwellMs: 800 });
  });

  it("keep what was chosen across a reload", () => {
    setScanMs(2200);
    setDwellMs(1200);
    forgetSettings();
    expect(getSettings()).toMatchObject({ scanMs: 2200, dwellMs: 1200 });
  });

  it("keep scan speed within 0.6 to 3 s and dwell within 0.5 to 2 s", () => {
    setScanMs(100);
    expect(getSettings().scanMs).toBe(600);
    setScanMs(99_999);
    expect(getSettings().scanMs).toBe(3000);
    setDwellMs(100);
    expect(getSettings().dwellMs).toBe(500);
    setDwellMs(99_999);
    expect(getSettings().dwellMs).toBe(2000);
    localStorage.setItem("onbeat:scan-ms", "nonsense");
    forgetSettings();
    expect(getSettings().scanMs).toBe(1500);
  });
});

describe("InputSettings", () => {
  it("offers scan mode and speed to someone who uses a switch", () => {
    render(<InputSettings input="switch" />);
    expect(screen.getByRole("radio", { name: "Moves by itself" })).toBeChecked();
    fireEvent.click(screen.getByRole("radio", { name: "One press at a time" }));
    expect(getSettings().scanMode).toBe("step");
    // The speed is for auto scan only.
    expect(screen.queryByRole("slider", { name: /Scan speed/ })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Moves by itself" }));
    const speed = screen.getByRole("slider", { name: /Scan speed: 1\.5 seconds/ });
    expect(speed).toHaveAttribute("min", "600");
    expect(speed).toHaveAttribute("max", "3000");
    fireEvent.change(speed, { target: { value: "2500" } });
    expect(getSettings().scanMs).toBe(2500);
  });

  it("offers dwell time to someone who hovers or looks", () => {
    render(<InputSettings input="dwell" />);
    const dwell = screen.getByRole("slider", { name: /Dwell time: 0\.8 seconds/ });
    expect(dwell).toHaveAttribute("min", "500");
    expect(dwell).toHaveAttribute("max", "2000");
    fireEvent.change(dwell, { target: { value: "1500" } });
    expect(getSettings().dwellMs).toBe(1500);
  });

  it("offers nothing to anyone else", () => {
    const { container } = render(<InputSettings input="touch" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("long press and select pause", () => {
  it("start at 1 s and 0.25 s, stay in range and can be set by someone who uses a switch", () => {
    expect(getSettings()).toMatchObject({ longPressMs: 1000, selectDebounceMs: 250 });
    setLongPressMs(10);
    expect(getSettings().longPressMs).toBe(500);
    setSelectDebounceMs(99_999);
    expect(getSettings().selectDebounceMs).toBe(1000);
    forgetSettings();
    expect(getSettings()).toMatchObject({ longPressMs: 500, selectDebounceMs: 1000 });
  });

  it("are offered in the switch settings", () => {
    render(<InputSettings input="switch" />);
    fireEvent.change(screen.getByRole("slider", { name: /Hold to finish typing: 1\.0 seconds/ }), { target: { value: "2000" } });
    expect(getSettings().longPressMs).toBe(2000);
    fireEvent.change(screen.getByRole("slider", { name: /Pause after a press: 0\.3 seconds/ }), { target: { value: "0" } });
    expect(getSettings().selectDebounceMs).toBe(0);
  });
});

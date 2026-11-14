import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FloorBar } from "@/components/floor-bar";
import { adaptation } from "@/harness/ability/capacity";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import { forgetSettings, setScanMode, setScanMs } from "@/lib/settings";
import { ScanProvider } from "./use-scanning";

function switchUser(ui: React.ReactNode) {
  const value = { profile: DEFAULT_ABILITY, mode: "minimal" as const, adaptation: { ...adaptation("minimal", DEFAULT_ABILITY), scanning: true, confirmAmbiguous: false } };
  return render(
    <CapacityProvider value={value}>
      <ScanProvider>{ui}</ScanProvider>
    </CapacityProvider>,
  );
}
const key = (k: string) => fireEvent.keyDown(document.body, { key: k, code: k === " " ? "Space" : k });
const where = () => document.querySelector('[aria-label="Switch controls"] [role=status]')?.textContent ?? "";

beforeEach(() => {
  localStorage.clear();
  forgetSettings();
});
afterEach(() => {
  vi.useRealTimers();
  forgetSettings();
});

describe("a switch user can always leave a group", () => {
  it("step: Floor lines, into it, Back, group level, nothing said", () => {
    setScanMode("step");
    const onSay = vi.fn();
    switchUser(<FloorBar tone="polite" onSay={onSay} />);
    expect(where()).toBe("Quick phrases");
    key("Enter");
    for (let i = 0; i < 40 && where() !== "Back"; i++) key(" ");
    expect(where()).toBe("Back");
    key("Enter");
    expect(where()).toBe("Quick phrases");
    expect(onSay).not.toHaveBeenCalled();
  });

  it("auto: the same", async () => {
    setScanMode("auto");
    setScanMs(600);
    vi.useFakeTimers();
    const onSay = vi.fn();
    switchUser(<FloorBar tone="polite" onSay={onSay} />);
    key("x");
    expect(where()).not.toBe("Floor lines");
    for (let i = 0; i < 40 && where() !== "Back"; i++) await act(async () => void (await vi.advanceTimersByTimeAsync(600)));
    expect(where()).toBe("Back");
    key("x");
    expect(where()).toBe("Quick phrases");
    expect(onSay).not.toHaveBeenCalled();
  });
});

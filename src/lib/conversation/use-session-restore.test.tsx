import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Turn } from "@/lib/types";
import type { ConversationAction } from "./reducer";
import { loadSession } from "./restore";
import { SAVE_DEBOUNCE_MS, useSessionRestore } from "./use-session-restore";

const turn = (id: string, text: string, speaker: Turn["speaker"] = "partner"): Turn => ({ id, speaker, text, at: 1 });

function setup(initial: { profileId: string | null; turns: Turn[]; offTheRecord?: boolean }) {
  const dispatch = vi.fn<(a: ConversationAction) => void>();
  const hook = renderHook(
    (p: { profileId: string | null; turns: Turn[]; offTheRecord?: boolean }) =>
      useSessionRestore({ profileId: p.profileId, state: { turns: p.turns }, dispatch, offTheRecord: p.offTheRecord ?? false, hasNote: () => true }),
    { initialProps: initial },
  );
  return { ...hook, dispatch };
}

beforeEach(() => {
  sessionStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("useSessionRestore", () => {
  it("saves once, after the debounce", () => {
    setup({ profileId: "a", turns: [turn("1", "Hello")] });
    act(() => void vi.advanceTimersByTime(SAVE_DEBOUNCE_MS - 1));
    expect(loadSession(Date.now())).toBeNull();
    act(() => void vi.advanceTimersByTime(1));
    expect(loadSession(Date.now())?.lines.map((l) => l.text)).toEqual(["Hello"]);
  });

  it("drops a pending save when the profile changes, so the old lines are never filed under the new profile", () => {
    const { rerender } = setup({ profileId: "a", turns: [turn("1", "Hello from A")] });
    act(() => void vi.advanceTimersByTime(SAVE_DEBOUNCE_MS - 50));
    rerender({ profileId: "b", turns: [] });
    act(() => void vi.advanceTimersByTime(SAVE_DEBOUNCE_MS * 3));
    const snap = loadSession(Date.now());
    expect(JSON.stringify(snap)).not.toContain("Hello from A");
  });

  it("writes on pagehide without waiting for the debounce", () => {
    setup({ profileId: "a", turns: [turn("1", "Hello")] });
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(loadSession(Date.now())?.lines).toHaveLength(1);
  });

  it("writes nothing off the record, even on pagehide", () => {
    setup({ profileId: "a", turns: [turn("1", "Hello")], offTheRecord: true });
    act(() => void window.dispatchEvent(new Event("pagehide")));
    act(() => void vi.advanceTimersByTime(SAVE_DEBOUNCE_MS * 2));
    expect(sessionStorage.getItem("onbeat.session")).toBeNull();
  });
});

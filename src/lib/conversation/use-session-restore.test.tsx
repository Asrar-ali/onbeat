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

  it("saves where a typed-on-their-phone line came from, and puts it back marked untrusted", () => {
    const typed: Turn = { id: "1", speaker: "partner", text: "Breathe in", at: 1, via: "Typed by Dr. Patel's phone", untrusted: true };
    setup({ profileId: "a", turns: [typed] });
    act(() => void vi.advanceTimersByTime(SAVE_DEBOUNCE_MS));
    expect(loadSession(Date.now())?.lines).toEqual([{ who: "partner", text: "Breathe in", at: 1, via: "Typed by Dr. Patel's phone", untrusted: true }]);
    const { dispatch } = setup({ profileId: "a", turns: [] });
    const restored = dispatch.mock.calls.map(([a]) => a).find((a) => a.type === "restore");
    expect(restored && restored.type === "restore" && restored.turns[0]).toMatchObject({ text: "Breathe in", via: "Typed by Dr. Patel's phone", untrusted: true });
  });

  it("drops a pending save when the profile changes: nothing is written at the old save time, and none under the old profile", () => {
    const { rerender } = setup({ profileId: "a", turns: [turn("1", "Hello from A")] });
    act(() => void vi.advanceTimersByTime(SAVE_DEBOUNCE_MS - 50));
    rerender({ profileId: "b", turns: [turn("2", "Hello from B")] });
    // Where A's own timer would have fired: without the cancel, B's lines would already be written.
    act(() => void vi.advanceTimersByTime(60));
    expect(sessionStorage.getItem("onbeat.session")).toBeNull();
    act(() => void vi.advanceTimersByTime(SAVE_DEBOUNCE_MS));
    const snap = loadSession(Date.now());
    expect(snap?.profileId).toBe("b");
    expect(JSON.stringify(snap)).not.toContain("Hello from A");
  });

  it("discard throws the conversation away, cancels a waiting write and stops later ones for that profile", () => {
    const { result, rerender } = setup({ profileId: "a", turns: [turn("1", "Hello")] });
    act(() => void vi.advanceTimersByTime(SAVE_DEBOUNCE_MS - 50));
    act(() => result.current.discard());
    act(() => void vi.advanceTimersByTime(SAVE_DEBOUNCE_MS * 2));
    expect(sessionStorage.getItem("onbeat.session")).toBeNull();
    rerender({ profileId: "a", turns: [turn("1", "Hello"), turn("2", "More")] });
    act(() => void vi.advanceTimersByTime(SAVE_DEBOUNCE_MS * 2));
    expect(sessionStorage.getItem("onbeat.session")).toBeNull();
  });

  it("keeps a line's last on-the-record text once off-the-record words were added to it", () => {
    const { rerender } = setup({ profileId: "a", turns: [turn("1", "So the physio")] });
    rerender({ profileId: "a", turns: [turn("1", "So the physio moved to Thursdays")], offTheRecord: true });
    rerender({ profileId: "a", turns: [turn("1", "So the physio moved to Thursdays next week")], offTheRecord: false });
    act(() => void vi.advanceTimersByTime(SAVE_DEBOUNCE_MS * 2));
    expect(loadSession(Date.now())?.lines.map((l) => l.text)).toEqual(["So the physio"]);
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

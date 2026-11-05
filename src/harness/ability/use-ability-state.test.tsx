import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { memoryKeyValue, type KeyValue } from "@/lib/profiles/kv";
import { forgetSettings } from "@/lib/settings";
import { DEFAULT_ABILITY } from "./profile";
import { dayKey, energyKey, firstDayKey, loadEnergy, saveAbility, saveEnergy } from "./store";
import { useAbilityState } from "./use-ability-state";

const MONDAY = new Date(2026, 9, 26, 9, 0);
const TUESDAY = new Date(2026, 9, 27, 9, 0);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  forgetSettings();
});

/** A profile database where profiles "p", "a" and "b" were first opened before Monday, so the daily question applies. */
function seeded(): KeyValue {
  const kv = memoryKeyValue();
  for (const id of ["p", "a", "b"]) void kv.set(firstDayKey(id), "2026-10-20");
  return kv;
}

function setup(kv: KeyValue, profileId: string | null = "p", now = MONDAY) {
  return renderHook(() => useAbilityState({ profileId, kv, now: () => now }));
}

describe("useAbilityState", () => {
  it("is full capacity and asks nothing before a profile is open", () => {
    const { result } = setup(seeded(), null);
    expect(result.current).toMatchObject({ profile: DEFAULT_ABILITY, mode: "full", needsCheckIn: false });
    expect(result.current.adaptation.options).toBe(3);
  });

  it("waits for storage before it asks, so the question never flashes up for someone who answered", async () => {
    const kv = seeded();
    await saveEnergy("p", dayKey(MONDAY), "good", kv);
    const { result } = setup(kv);
    expect(result.current.needsCheckIn).toBe(false);
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.needsCheckIn).toBe(false);
  });

  it("loads the saved abilities and today's answer", async () => {
    const kv = seeded();
    await saveAbility("p", { ...DEFAULT_ABILITY, hands: "unreliable" }, kv);
    await saveEnergy("p", dayKey(MONDAY), "okay", kv);
    const { result } = setup(kv);
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current).toMatchObject({ mode: "simple", energy: "okay", needsCheckIn: false });
  });

  it("asks once a day: a new day asks again, and an answer ends the asking", async () => {
    const kv = seeded();
    const first = setup(kv);
    await waitFor(() => expect(first.result.current.needsCheckIn).toBe(true));
    await act(() => first.result.current.chooseEnergy("good"));
    expect(first.result.current.needsCheckIn).toBe(false);
    first.unmount();

    const sameDay = setup(kv);
    await waitFor(() => expect(sameDay.result.current.ready).toBe(true));
    expect(sameDay.result.current.needsCheckIn).toBe(false);
    sameDay.unmount();

    const nextDay = setup(kv, "p", TUESDAY);
    await waitFor(() => expect(nextDay.result.current.needsCheckIn).toBe(true));
    expect(nextDay.result.current.energy).toBeUndefined();
  });

  it("Low switches to minimal: two replies, bigger targets, and it is saved", async () => {
    const kv = seeded();
    const { result } = setup(kv);
    await waitFor(() => expect(result.current.needsCheckIn).toBe(true));
    expect(result.current.mode).toBe("full");
    await act(() => result.current.chooseEnergy("low"));
    expect(result.current.mode).toBe("minimal");
    expect(result.current.adaptation).toMatchObject({ options: 2, targetPx: 72, maxReplyWords: 8 });
    expect(await loadEnergy("p", dayKey(MONDAY), kv)).toBe("low");
  });

  it("Skip stores nothing and does not ask again that day, even after a reload", async () => {
    const kv = seeded();
    const first = setup(kv);
    await waitFor(() => expect(first.result.current.needsCheckIn).toBe(true));
    act(() => first.result.current.skipCheckIn());
    expect(first.result.current.needsCheckIn).toBe(false);
    expect(first.result.current.mode).toBe("full");
    expect(await kv.get(energyKey("p", dayKey(MONDAY)))).toBeUndefined();
    first.unmount();

    const reloaded = setup(kv);
    await waitFor(() => expect(reloaded.result.current.ready).toBe(true));
    expect(reloaded.result.current.needsCheckIn).toBe(false);

    const nextDay = setup(kv, "p", TUESDAY);
    await waitFor(() => expect(nextDay.result.current.needsCheckIn).toBe(true));
  });

  it("changes and saves the abilities", async () => {
    const kv = seeded();
    const { result } = setup(kv);
    await waitFor(() => expect(result.current.ready).toBe(true));
    await act(() => result.current.changeProfile({ ...DEFAULT_ABILITY, input: "switch" }));
    expect(result.current).toMatchObject({ mode: "minimal" });
    expect(result.current.adaptation.scanning).toBe(true);
    expect(await kv.get("ability:p")).toMatchObject({ input: "switch" });
  });

  it("keeps each profile's answers apart", async () => {
    const kv = seeded();
    await saveEnergy("a", dayKey(MONDAY), "low", kv);
    const { result, rerender } = renderHook(({ id }) => useAbilityState({ profileId: id, kv, now: () => MONDAY }), { initialProps: { id: "a" } });
    await waitFor(() => expect(result.current.mode).toBe("minimal"));
    rerender({ id: "b" });
    await waitFor(() => expect(result.current.needsCheckIn).toBe(true));
    expect(result.current.mode).toBe("full");
  });

  it("does not ask on the first day a profile is opened, so the first spoken line comes first; it asks the next day", async () => {
    const kv = memoryKeyValue();
    const first = setup(kv);
    await waitFor(() => expect(first.result.current.ready).toBe(true));
    expect(first.result.current.needsCheckIn).toBe(false);
    first.unmount();

    const reopened = setup(kv);
    await waitFor(() => expect(reopened.result.current.ready).toBe(true));
    expect(reopened.result.current.needsCheckIn).toBe(false);
    reopened.unmount();

    expect(await kv.get(firstDayKey("p"))).toBe(dayKey(MONDAY));
    const nextDay = setup(kv, "p", TUESDAY);
    await waitFor(() => expect(nextDay.result.current.needsCheckIn).toBe(true));
  });
});

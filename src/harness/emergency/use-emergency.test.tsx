import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { DEFAULT_EMERGENCY_MESSAGE, saveEmergency } from "./store";
import { READ_WAIT_MS, useEmergencyCard } from "./use-emergency";

describe("useEmergencyCard", () => {
  it("starts with the default card, then the profile's own", async () => {
    const kv = memoryKeyValue();
    await saveEmergency("p1", { message: "Please call Sam.", contacts: [{ name: "Sam", phone: "555 0100" }] }, kv);
    const { result } = renderHook(() => useEmergencyCard("p1", kv));
    expect(result.current.card.message).toBe(DEFAULT_EMERGENCY_MESSAGE);
    await waitFor(() => expect(result.current.card.message).toBe("Please call Sam."));
    expect(result.current.card.contacts).toEqual([{ name: "Sam", phone: "555 0100" }]);
  });

  it("keeps a saved card, per profile", async () => {
    const kv = memoryKeyValue();
    const { result, rerender } = renderHook(({ id }: { id: string | null }) => useEmergencyCard(id, kv), { initialProps: { id: "p1" as string | null } });
    await waitFor(() => expect(result.current.ready).toBe(true));
    await act(async () => result.current.save?.({ message: "Call my sister.", contacts: [] }));
    expect(result.current.card.message).toBe("Call my sister.");
    rerender({ id: "p2" });
    await waitFor(() => expect(result.current.card.message).toBe(DEFAULT_EMERGENCY_MESSAGE));
    rerender({ id: "p1" });
    await waitFor(() => expect(result.current.card.message).toBe("Call my sister."));
  });

  it("has the default card and cannot save when there is no profile (a demo)", () => {
    const { result } = renderHook(() => useEmergencyCard(null, memoryKeyValue()));
    expect(result.current.card.message).toBe(DEFAULT_EMERGENCY_MESSAGE);
    expect(result.current.save).toBeUndefined();
  });

  it("still uses the new words when the device cannot store them, and says it could not", async () => {
    const kv = { ...memoryKeyValue(), set: async () => Promise.reject(new Error("full")) };
    const { result } = renderHook(() => useEmergencyCard("p1", kv));
    await waitFor(() => expect(result.current.ready).toBe(true));
    await act(async () => {
      await expect(result.current.save?.({ message: "Help me.", contacts: [] })).rejects.toThrow("full");
    });
    expect(result.current.card.message).toBe("Help me.");
  });
});

describe("useEmergencyCard ready", () => {
  it("is not ready until the profile's own card has been read, so the default is never said over it", async () => {
    const kv = memoryKeyValue();
    await saveEmergency("p1", { message: "Please call Sam.", contacts: [] }, kv);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = { ...kv, get: async <T,>(key: string) => (await gate, kv.get<T>(key)) };
    const { result } = renderHook(() => useEmergencyCard("p1", slow));
    expect(result.current.ready).toBe(false);
    await act(async () => release());
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.card.message).toBe("Please call Sam.");
  });

  it("is ready at once with no profile, since the default is all there is", () => {
    const { result } = renderHook(() => useEmergencyCard(null, memoryKeyValue()));
    expect(result.current.ready).toBe(true);
  });

  it("turns ready after a short wait even if storage never answers, so the button is never dead", async () => {
    vi.useFakeTimers();
    try {
      const never = { ...memoryKeyValue(), get: () => new Promise<never>(() => {}) };
      const { result } = renderHook(() => useEmergencyCard("p1", never));
      expect(result.current.ready).toBe(false);
      await act(async () => {
        vi.advanceTimersByTime(READ_WAIT_MS + 10);
      });
      expect(result.current.ready).toBe(true);
      expect(result.current.card.message).toBe(DEFAULT_EMERGENCY_MESSAGE);
    } finally {
      vi.useRealTimers();
    }
  });
});

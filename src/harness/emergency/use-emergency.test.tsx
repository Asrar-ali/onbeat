import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { DEFAULT_EMERGENCY_MESSAGE, saveEmergency } from "./store";
import { useEmergencyCard } from "./use-emergency";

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

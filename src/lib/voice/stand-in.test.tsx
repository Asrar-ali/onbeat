import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { loadStandIn, resetStandIn, setStandIn, standInKnown, useStandInVoice } from "./stand-in";

beforeEach(() => resetStandIn());
afterEach(() => vi.unstubAllGlobals());

describe("whether the server speaks OnBeat voices from ElevenLabs", () => {
  it("is yes only when the server says standIn is true, and asks once", async () => {
    const fn = vi.fn(async () => Response.json({ voices: [], standIn: true }));
    vi.stubGlobal("fetch", fn);
    expect(await loadStandIn()).toBe(true);
    expect(await loadStandIn()).toBe(true);
    expect(standInKnown()).toBe(true);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("is no when the server says no, refuses, or cannot be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ voices: [], standIn: false })));
    expect(await loadStandIn()).toBe(false);
    resetStandIn();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "unconfigured" }, { status: 503 })));
    expect(await loadStandIn()).toBe(false);
    resetStandIn();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await loadStandIn()).toBe(false);
    expect(standInKnown()).toBe(false);
  });

  it("the hook turns yes once known, and asks nothing for a voice made on this device", async () => {
    const fn = vi.fn(async () => Response.json({ voices: [], standIn: true }));
    vi.stubGlobal("fetch", fn);
    const skipped = renderHook(() => useStandInVoice(true));
    expect(skipped.result.current).toBe(false);
    expect(fn).not.toHaveBeenCalled();
    skipped.unmount();
    // Passive without `ask`: the screen makes no request of its own.
    const quiet = renderHook(() => useStandInVoice());
    expect(fn).not.toHaveBeenCalled();
    quiet.unmount();
    const { result } = renderHook(() => useStandInVoice(false, true));
    expect(result.current).toBe(false);
    await waitFor(() => expect(result.current).toBe(true));
  });

  it("follows what the wake call says", () => {
    const { result } = renderHook(() => useStandInVoice());
    expect(result.current).toBe(false);
    act(() => setStandIn(true));
    expect(result.current).toBe(true);
    act(() => setStandIn(false));
    expect(result.current).toBe(false);
  });

  it("says no for a voice made on this device, whatever the server has", () => {
    setStandIn(true);
    expect(renderHook(() => useStandInVoice(true)).result.current).toBe(false);
  });
});

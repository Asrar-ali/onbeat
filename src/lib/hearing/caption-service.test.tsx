import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captionServiceKnown, loadCaptionService, noteCaptionHeader, resetCaptionService, setCaptionService, useCaptionService } from "./caption-service";
import { createCloudCaptions } from "./cloud-captions";

beforeEach(() => resetCaptionService());
afterEach(() => vi.unstubAllGlobals());

const answer = (service: unknown) => vi.fn(async () => Response.json({ service }));

describe("which service Clearer captions use", () => {
  it("asks GET /api/transcribe once and keeps the answer", async () => {
    const fn = answer("elevenlabs");
    vi.stubGlobal("fetch", fn);
    expect(await loadCaptionService()).toBe("elevenlabs");
    expect(await loadCaptionService()).toBe("elevenlabs");
    expect(captionServiceKnown()).toBe("elevenlabs");
    expect(fn).toHaveBeenCalledTimes(1);
    expect((fn.mock.calls[0] as unknown[])[0]).toBe("/api/transcribe");
  });

  it("knows Deepgram, and treats a none or unrecognised answer as unknown", async () => {
    vi.stubGlobal("fetch", answer("deepgram"));
    expect(await loadCaptionService()).toBe("deepgram");
    resetCaptionService();
    vi.stubGlobal("fetch", answer(null));
    expect(await loadCaptionService()).toBeNull();
    resetCaptionService();
    vi.stubGlobal("fetch", answer("whisper"));
    expect(await loadCaptionService()).toBeNull();
  });

  it("claims nothing when the server refuses or cannot be reached, and asks again next time", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "paused" }, { status: 503 })));
    expect(await loadCaptionService()).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    expect(await loadCaptionService()).toBeNull();
    expect(captionServiceKnown()).toBeNull();
    const ok = answer("deepgram");
    vi.stubGlobal("fetch", ok);
    expect(await loadCaptionService()).toBe("deepgram");
    expect(ok).toHaveBeenCalledTimes(1);
  });

  it("the hook is passive without ask, asks when told to, and follows changes", async () => {
    const fn = answer("elevenlabs");
    vi.stubGlobal("fetch", fn);
    const quiet = renderHook(() => useCaptionService());
    expect(quiet.result.current).toBeNull();
    expect(fn).not.toHaveBeenCalled();
    quiet.unmount();
    const { result } = renderHook(() => useCaptionService(true));
    await waitFor(() => expect(result.current).toBe("elevenlabs"));
    act(() => setCaptionService("deepgram"));
    expect(result.current).toBe("deepgram");
  });

  it("learns the service from the header of a caption answer", () => {
    noteCaptionHeader(new Response("{}", { headers: { "x-onbeat-captions": "elevenlabs" } }));
    expect(captionServiceKnown()).toBe("elevenlabs");
    noteCaptionHeader(new Response("{}", { headers: { "x-onbeat-captions": "deepgram" } }));
    expect(captionServiceKnown()).toBe("deepgram");
    noteCaptionHeader(new Response("{}", { headers: { "x-onbeat-captions": "mystery" } }));
    noteCaptionHeader(new Response("{}"));
    expect(captionServiceKnown()).toBe("deepgram");
  });

  it("is set by a successful caption, so the screen names the service that answered", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ text: "Hi." }), { status: 200, headers: { "x-onbeat-captions": "elevenlabs" } }));
    const refine = createCloudCaptions({ enabled: () => true, fetchImpl });
    expect(await refine(new Float32Array(1600))).toBe("Hi.");
    expect(captionServiceKnown()).toBe("elevenlabs");
  });
});

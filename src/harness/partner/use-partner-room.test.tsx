import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Turn } from "@/lib/types";
import { CAPTION_EVERY_MS } from "./client";
import { usePartnerRoom } from "./use-partner-room";

const created = { code: "ABC234", hostToken: "host-token-host-token-1", partnerKey: "partner-key-partner-key", createdAt: 1, expiresAt: 2 };

class FakeSource {
  static all: FakeSource[] = [];
  readyState = 1;
  onmessage: ((e: { data: string; lastEventId: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {
    FakeSource.all.push(this);
  }
  close() {
    this.closed = true;
  }
  emit(data: object, id = "1") {
    this.onmessage?.({ data: JSON.stringify(data), lastEventId: id });
  }
}

type Body = { op: string; events?: { t: string; text?: string }[] };
let calls: { url: string; body: Body }[];
let fetchMock: ReturnType<typeof vi.fn>;

const turn = (id: string, text: string, speaker: Turn["speaker"] = "user", extra: Partial<Turn> = {}): Turn => ({ id, speaker, text, at: 1, ...extra });

interface Props {
  turns: Turn[];
  partial: string;
  typed: string;
  offTheRecord: boolean;
  partnerName?: string;
  ownerKey?: string | null;
}
const base: Props = { turns: [], partial: "", typed: "", offTheRecord: false };

function setup(initial: Props = base) {
  const onTyped = vi.fn<(text: string, label: string) => void>();
  const hook = renderHook((p: Props) => usePartnerRoom({ ...p, onTyped }), { initialProps: initial });
  return { ...hook, onTyped };
}

const published = () => calls.filter((c) => c.body.op === "publish").flatMap((c) => c.body.events!.map((e) => `${e.t}:${e.text ?? ""}`));

async function startSharing(result: { current: ReturnType<typeof usePartnerRoom> }) {
  await act(async () => {
    await result.current.start();
  });
}
const settle = (ms = CAPTION_EVERY_MS + 10) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  FakeSource.all = [];
  calls = [];
  fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Body;
    calls.push({ url: String(url), body });
    return body.op === "create" ? Response.json(created) : new Response(null, { status: 204 });
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeSource);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("usePartnerRoom", () => {
  it("starts off; start makes a room and gives the link for the QR code", async () => {
    const { result } = setup();
    expect(result.current.status).toBe("off");
    expect(result.current.link).toBeNull();
    await startSharing(result);
    expect(result.current.status).toBe("live");
    expect(result.current.code).toBe("ABC234");
    expect(result.current.link).toBe(`${window.location.origin}/p/ABC234?k=partner-key-partner-key`);
  });

  it("says plainly when the room could not be made", async () => {
    fetchMock.mockImplementationOnce(async () => new Response("{}", { status: 503 }));
    const { result } = setup();
    await startSharing(result);
    expect(result.current.status).toBe("error");
    expect(result.current.message).toMatch(/couldn't start sharing/i);
    expect(result.current.link).toBeNull();
  });

  it("publishes the captions, the lines the person says and a typing signal, but not what was said before sharing began", async () => {
    const { result, rerender } = setup({ ...base, turns: [turn("a", "An old line of mine"), turn("b", "An old line of theirs", "partner")] });
    await startSharing(result);
    await settle();
    expect(published()).toEqual([]);

    rerender({ ...base, turns: [turn("a", "An old line of mine"), turn("b", "An old line of theirs", "partner")], partial: "Where does it" });
    await settle();
    rerender({ ...base, turns: [turn("a", "An old line of mine"), turn("b", "An old line of theirs", "partner"), turn("c", "My left knee.")], partial: "", typed: "Since" });
    await settle();
    expect(published()).toEqual(["caption:Where does it", "caption:An old line of theirs", "spoken:My left knee.", "typing:"]);
  });

  it("does not put a line typed on the other person's phone into the captions", async () => {
    const { result, rerender } = setup();
    await startSharing(result);
    rerender({ ...base, turns: [turn("t", "Breathe in", "partner", { via: "Typed on their phone", untrusted: true })] });
    await settle();
    expect(published()).toEqual([]);
  });

  it("clears the partner's captions when the conversation is cleared", async () => {
    const { result, rerender } = setup();
    await startSharing(result);
    rerender({ ...base, turns: [turn("h", "Hello there", "partner")] });
    await settle();
    rerender(base);
    await settle();
    expect(published()).toEqual(["caption:Hello there", "caption:"]);
  });

  it("stops relaying when off the record", async () => {
    const { result, rerender } = setup();
    await startSharing(result);
    rerender({ ...base, turns: [turn("a", "Before it, on the record.")] });
    await settle();
    expect(published()).toEqual(["spoken:Before it, on the record."]);
    calls.length = 0;

    // Off the record: nothing said, heard or typed leaves the device.
    rerender({ ...base, offTheRecord: true, turns: [turn("a", "Before it, on the record.")] });
    rerender({ ...base, offTheRecord: true, turns: [turn("a", "Before it, on the record."), turn("b", "Said off the record.")], partial: "Heard off the record", typed: "typing off the record" });
    rerender({ ...base, offTheRecord: true, turns: [turn("a", "Before it, on the record."), turn("b", "Said off the record."), turn("c", "Their words off the record", "partner")], partial: "" });
    await settle(10_000);
    expect(calls).toEqual([]);

    // Back on the record: only what comes next is shared, never what was said while it was off.
    rerender({ ...base, offTheRecord: false, turns: [turn("a", "Before it, on the record."), turn("b", "Said off the record."), turn("c", "Their words off the record", "partner")] });
    await settle(10_000);
    expect(published()).toEqual([]);
    rerender({ ...base, turns: [turn("a", "Before it, on the record."), turn("b", "Said off the record."), turn("c", "Their words off the record", "partner"), turn("d", "Back on the record.")] });
    await settle();
    expect(published()).toEqual(["spoken:Back on the record."]);
  });

  it("going off the record drops a line that was still waiting to be sent", async () => {
    const { result, rerender } = setup();
    await startSharing(result);
    rerender({ ...base, turns: [turn("a", "Not sent yet")] });
    // The line is waiting for its 250 ms; off the record comes first.
    rerender({ ...base, offTheRecord: true, turns: [turn("a", "Not sent yet")] });
    await settle(10_000);
    expect(published()).toEqual([]);
  });

  it("hands over what the other person types, labelled with the name of who the person is talking with", async () => {
    const { result, onTyped } = setup({ ...base, partnerName: "Dr. Patel" });
    await startSharing(result);
    expect(FakeSource.all[0].url).toContain("/api/partner?code=ABC234&token=");
    act(() => FakeSource.all[0].emit({ t: "from_partner", text: "Does it hurt?", at: 1 }, "3"));
    expect(onTyped).toHaveBeenCalledWith("Does it hurt?", "Typed by Dr. Patel's phone");
  });

  it("uses the name as it is now, and a plain label when nobody is picked", async () => {
    const { result, rerender, onTyped } = setup();
    await startSharing(result);
    act(() => FakeSource.all[0].emit({ t: "from_partner", text: "One", at: 1 }, "1"));
    rerender({ ...base, partnerName: "Sam" });
    act(() => FakeSource.all[0].emit({ t: "from_partner", text: "Two", at: 2 }, "2"));
    expect(onTyped.mock.calls).toEqual([
      ["One", "Typed on their phone"],
      ["Two", "Typed by Sam's phone"],
    ]);
  });

  it("stop ends the room, closes the stream and stops publishing", async () => {
    const { result, rerender } = setup();
    await startSharing(result);
    await act(async () => {
      await result.current.stop();
    });
    expect(result.current.status).toBe("off");
    expect(result.current.link).toBeNull();
    expect(calls.at(-1)?.body).toMatchObject({ op: "end", code: "ABC234", hostToken: created.hostToken });
    expect(FakeSource.all[0].closed).toBe(true);
    calls.length = 0;
    rerender({ ...base, turns: [turn("x", "After the end")] });
    await settle(5000);
    expect(calls).toEqual([]);
  });

  it("goes back to off, with a message, when the room ends from the other side", async () => {
    const { result } = setup();
    await startSharing(result);
    act(() => FakeSource.all[0].emit({ t: "ended", at: 1 }));
    expect(result.current.status).toBe("off");
    expect(result.current.message).toMatch(/sharing has ended/i);
  });

  it("ends the room when another profile is opened, so one person's conversation is never shown under another's room", async () => {
    const { result, rerender } = setup({ ...base, ownerKey: "profile-a" });
    await startSharing(result);
    rerender({ ...base, ownerKey: "profile-a" });
    expect(result.current.status).toBe("live");
    rerender({ ...base, ownerKey: "profile-b" });
    await settle();
    expect(result.current.status).toBe("off");
    expect(calls.at(-1)?.body.op).toBe("end");
  });

  it("ends the room by beacon when the page goes away", async () => {
    const beacon = vi.fn(() => true);
    vi.stubGlobal("navigator", { ...navigator, sendBeacon: beacon });
    const { result } = setup();
    await startSharing(result);
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(beacon).toHaveBeenCalledTimes(1);
    expect(beacon.mock.calls[0]).toEqual(["/api/partner", expect.any(Blob)]);
  });
});

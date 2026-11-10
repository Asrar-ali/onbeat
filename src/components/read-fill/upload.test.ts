import { describe, expect, it, vi } from "vitest";
import { uploadDocument } from "./upload";

const reply = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })) as unknown as typeof fetch;

describe("uploadDocument", () => {
  it("refuses 4 MB and one byte before sending anything", async () => {
    const fetchImpl = reply(200, {});
    const out = await uploadDocument(new File([new Uint8Array(4 * 1024 * 1024 + 1)], "big.pdf"), {}, fetchImpl);
    expect(out).toEqual({ ok: false, message: "That file is too big. Try a photo or a smaller file, up to 4 MB." });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("gives the document's words back", async () => {
    const out = await uploadDocument(new File(["x"], "a.txt"), {}, reply(200, { text: "Dear Maya", truncated: false, via: "text" }));
    expect(out).toEqual({ ok: true, text: "Dear Maya", truncated: false, via: "text" });
  });

  it("passes on the server's plain message, including the no-vision one", async () => {
    const message = "I can read typed documents. Photos need a vision model.";
    expect(await uploadDocument(new File(["x"], "a.png"), {}, reply(422, { error: "no_vision", message }))).toEqual({ ok: false, message });
  });

  it("says the day's allowance is used up, or the minute's, in different words", async () => {
    const day = await uploadDocument(new File(["x"], "a.txt"), {}, reply(429, { error: "daily_cap" }));
    expect(day).toEqual({ ok: false, message: expect.stringMatching(/tomorrow/) });
    const minute = await uploadDocument(new File(["x"], "a.txt"), {}, reply(429, { error: "rate_limited" }));
    expect(minute).toEqual({ ok: false, message: expect.stringMatching(/a minute/) });
  });

  it("says the helper is switched off, and when the network is down", async () => {
    expect(await uploadDocument(new File(["x"], "a.txt"), {}, reply(503, { error: "paused" }))).toEqual({
      ok: false,
      message: "The helper is switched off right now. Talk and your phrases still work.",
    });
    const down = vi.fn(async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch;
    expect(await uploadDocument(new File(["x"], "a.txt"), {}, down)).toMatchObject({ ok: false, message: expect.stringContaining("couldn't reach") });
  });

  it("asks the server for private mode only when it is on", async () => {
    const fetchImpl = reply(200, { text: "x" });
    await uploadDocument(new File(["x"], "a.txt"), { privateMode: true }, fetchImpl);
    const form = (fetchImpl as unknown as { mock: { calls: [unknown, RequestInit][] } }).mock.calls[0][1].body as FormData;
    expect(form.get("private")).toBe("1");
  });
});

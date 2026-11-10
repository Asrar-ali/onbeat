import { describe, expect, it, vi } from "vitest";
import { notesFromDocument } from "./document-client";

const file = new File(["I'm Maya."], "me.txt");
const reply = (status: number, body: unknown) => vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));

describe("notesFromDocument", () => {
  it("returns the notes", async () => {
    const r = await notesFromDocument(file, reply(200, { notes: [{ kind: "about-me", text: "Hi" }], truncated: false }));
    expect(r).toEqual({ ok: true, notes: [{ kind: "about-me", text: "Hi" }], truncated: false, documentDate: null });
  });

  it("passes on how many items were not suggested", async () => {
    const r = await notesFromDocument(file, reply(200, { notes: [{ kind: "about-me", text: "Hi" }], truncated: false, notSuggested: 4 }));
    expect(r).toEqual({ ok: true, notes: [{ kind: "about-me", text: "Hi" }], truncated: false, notSuggested: 4, documentDate: null });
  });

  it("checks size and type before sending", async () => {
    const f = vi.fn();
    expect(await notesFromDocument(new File(["x"], "a.doc"), f)).toMatchObject({ ok: false, message: expect.stringContaining("Word (.docx)") });
    expect(await notesFromDocument(new File([new Uint8Array(4 * 1024 * 1024 + 1)], "a.pdf"), f)).toMatchObject({
      ok: false,
      message: expect.stringContaining("4 MB"),
    });
    expect(f).not.toHaveBeenCalled();
  });

  it("says the day's cap and the switch-off in their own words", async () => {
    expect(await notesFromDocument(file, reply(429, { error: "daily_cap" }))).toMatchObject({ ok: false, message: expect.stringMatching(/tomorrow.*type notes yourself/) });
    expect(await notesFromDocument(file, reply(503, { error: "paused" }))).toMatchObject({ ok: false, message: expect.stringMatching(/switched off.*type notes yourself/) });
    expect(await notesFromDocument(file, reply(429, { error: "rate_limited" }))).toMatchObject({ message: expect.stringContaining("Wait a minute") });
  });

  it("explains each failure in plain words", async () => {
    expect(await notesFromDocument(file, reply(422, { error: "no_text" }))).toMatchObject({ message: expect.stringContaining("couldn't find any text") });
    expect(await notesFromDocument(file, reply(503, { error: "unavailable" }))).toMatchObject({ message: expect.stringContaining("try again") });
    expect(await notesFromDocument(file, reply(429, { error: "rate_limited" }))).toMatchObject({ message: expect.stringContaining("minute") });
    expect(await notesFromDocument(file, vi.fn().mockResolvedValue(new Response("<html>", { status: 500 })))).toMatchObject({ ok: false });
    expect(await notesFromDocument(file, vi.fn().mockRejectedValue(new TypeError("offline")))).toMatchObject({ message: expect.stringContaining("connection") });
  });

  it("says when nothing useful was found", async () => {
    expect(await notesFromDocument(file, reply(200, { notes: [], truncated: false }))).toMatchObject({ ok: false, message: expect.stringContaining("No notes") });
  });

  it("re-mints an expired session once and sends the document again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200 })));
    let n = 0;
    const f = vi.fn(async () => (n++ === 0 ? new Response('{"error":"session"}', { status: 401 }) : new Response(JSON.stringify({ notes: [{ kind: "about-me", text: "Hi" }] }), { status: 200 })));
    expect(await notesFromDocument(file, f as unknown as typeof fetch)).toMatchObject({ ok: true });
    expect(f).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});

describe("notesFromDocument: the document's date", () => {
  it("passes on the document's own date and ignores anything that is not a date", async () => {
    const ok = await notesFromDocument(file, reply(200, { notes: [{ kind: "about-me", text: "Hi" }], documentDate: "2026-09-23" }));
    expect(ok).toMatchObject({ ok: true, documentDate: "2026-09-23" });
    const bad = await notesFromDocument(file, reply(200, { notes: [{ kind: "about-me", text: "Hi" }], documentDate: "yesterday" }));
    expect(bad).toMatchObject({ ok: true, documentDate: null });
  });
});

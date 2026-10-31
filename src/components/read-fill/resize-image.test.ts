import { describe, expect, it, vi } from "vitest";
import { JPEG_QUALITY, resizeImage, type ImageOps } from "./resize-image";
import { uploadDocument } from "./upload";

const photo = (bytes: number, name = "IMG_0001.HEIC.png", type = "image/png") => new File([new Uint8Array(bytes)], name, { type });

function ops(width: number, height: number, outBytes: number | null) {
  const encode = vi.fn(async (_i: unknown, _w: number, _h: number, _t: string, _q: number) => (outBytes === null ? null : new Blob([new Uint8Array(outBytes)])));
  const close = vi.fn();
  const impl: ImageOps = { decode: async () => ({ width, height, source: {}, close }), encode };
  return { impl, encode, close };
}

describe("resizeImage", () => {
  it("shrinks a big phone photo to 1600 px on the longest side, as a JPEG at quality 0.8", async () => {
    const { impl, encode, close } = ops(4000, 3000, 400_000);
    const out = await resizeImage(photo(6 * 1024 * 1024), impl);
    expect(encode).toHaveBeenCalledWith(expect.anything(), 1600, 1200, "image/jpeg", JPEG_QUALITY);
    expect(JPEG_QUALITY).toBe(0.8);
    expect(out.type).toBe("image/jpeg");
    expect(out.name).toBe("IMG_0001.HEIC.jpg");
    expect(out.size).toBe(400_000);
    expect(close).toHaveBeenCalled();
  });

  it("keeps a portrait photo's proportions", async () => {
    const { impl, encode } = ops(3000, 4000, 100_000);
    await resizeImage(photo(3 * 1024 * 1024), impl);
    expect(encode).toHaveBeenCalledWith(expect.anything(), 1200, 1600, "image/jpeg", 0.8);
  });

  it("leaves a small picture, a GIF, a document and a picture it can't read alone", async () => {
    const small = photo(200_000);
    expect(await resizeImage(small, ops(800, 600, 1).impl)).toBe(small);
    const gif = photo(5_000_000, "a.gif", "image/gif");
    expect(await resizeImage(gif, ops(4000, 3000, 1).impl)).toBe(gif);
    const pdf = new File([new Uint8Array(5_000_000)], "a.pdf", { type: "application/pdf" });
    expect(await resizeImage(pdf, ops(4000, 3000, 1).impl)).toBe(pdf);
    const broken = photo(5_000_000);
    expect(await resizeImage(broken, { decode: async () => Promise.reject(new Error("bad")), encode: async () => null })).toBe(broken);
    expect(await resizeImage(broken, ops(4000, 3000, null).impl)).toBe(broken);
  });

  it("keeps the original when the result is not smaller", async () => {
    const big = photo(2 * 1024 * 1024);
    expect(await resizeImage(big, ops(1500, 1000, 3 * 1024 * 1024).impl)).toBe(big);
  });
});

describe("uploadDocument with a big photo", () => {
  it("sends the shrunk picture, so a 6 MB photo is not refused as too big", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ text: "Dear Maya", truncated: false, via: "vision" }), { status: 200 })) as unknown as typeof fetch;
    const { impl } = ops(4000, 3000, 500_000);
    const original = photo(6 * 1024 * 1024);
    const out = await uploadDocument(original, { resize: (f) => resizeImage(f, impl) }, fetchImpl);
    expect(out).toMatchObject({ ok: true, text: "Dear Maya" });
    const sent = (fetchImpl as unknown as { mock: { calls: [unknown, RequestInit][] } }).mock.calls[0][1].body as FormData;
    const file = sent.get("file") as File;
    expect(file.size).toBe(500_000);
    expect(file.type).toBe("image/jpeg");
  });

  it("still refuses a photo that is over 4 MB after shrinking", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const out = await uploadDocument(photo(6 * 1024 * 1024), { resize: async (f) => f }, fetchImpl);
    expect(out).toMatchObject({ ok: false, message: "That file is too big. Try a photo or a smaller file, up to 4 MB." });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

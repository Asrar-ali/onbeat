// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelEntry } from "@/harness/router";
import { createCooldown } from "@/lib/server/providers";

const extractDocumentText = vi.fn<(name: string, bytes: Uint8Array) => Promise<string>>();
vi.mock("@/lib/server/document-text", async (orig) => ({ ...(await orig<typeof import("@/lib/server/document-text")>()), extractDocumentText }));

let models: ModelEntry[] = [];
vi.mock("@/harness/router", async (orig) => ({ ...(await orig<typeof import("@/harness/router")>()), rankedFor: () => models }));

const { readUpload, MIN_PDF_TEXT_CHARS } = await import("./document-reading");

const vision: ModelEntry = { id: "v", provider: "local", model: "v", tasks: ["vision.read"], tools: false, vision: true, privacy: "device", quality: 2, cost: 0, firstTokenMs: 1 };
const bytes = new Uint8Array([1, 2, 3]);
const THIN = "Page 1 of 3";
const TYPED = "Dear Maya, your visit is moved to May 3. Please call the clinic to confirm the new time.";

beforeEach(() => {
  extractDocumentText.mockReset();
  models = [];
});

describe("readUpload: a PDF whose text layer is thin", () => {
  it("is read by the vision model instead", async () => {
    extractDocumentText.mockResolvedValue(THIN);
    models = [vision];
    const read = vi.fn(async () => "Dear Maya, the whole scanned letter");
    const out = await readUpload("scan.pdf", bytes, { cooldown: createCooldown(), vision: read });
    expect(out).toMatchObject({ ok: true, via: "vision", text: "Dear Maya, the whole scanned letter" });
    expect(THIN.replace(/\s/g, "").length).toBeLessThan(MIN_PDF_TEXT_CHARS);
  });

  it("keeps a real typed PDF on the text path, with no model", async () => {
    extractDocumentText.mockResolvedValue(TYPED);
    models = [vision];
    const read = vi.fn();
    const out = await readUpload("letter.pdf", bytes, { cooldown: createCooldown(), vision: read });
    expect(out).toMatchObject({ ok: true, via: "text", text: TYPED });
    expect(read).not.toHaveBeenCalled();
  });

  it("falls back to the thin text when no vision model is set up or it fails", async () => {
    extractDocumentText.mockResolvedValue(THIN);
    expect(await readUpload("scan.pdf", bytes, { cooldown: createCooldown() })).toMatchObject({ ok: true, via: "text", text: THIN });
    models = [vision];
    const failing = vi.fn(async () => {
      throw new Error("down");
    });
    expect(await readUpload("scan.pdf", bytes, { cooldown: createCooldown(), vision: failing })).toMatchObject({ ok: true, via: "text", text: THIN });
  });

  it("says photos need a vision model when there is no text at all", async () => {
    extractDocumentText.mockResolvedValue("");
    expect(await readUpload("scan.pdf", bytes, { cooldown: createCooldown() })).toEqual({ ok: false, error: "no_vision" });
  });

  it("does not send a short Word or text file to vision", async () => {
    extractDocumentText.mockResolvedValue("Hi");
    models = [vision];
    expect(await readUpload("note.txt", bytes, { cooldown: createCooldown(), vision: vi.fn() })).toMatchObject({ ok: true, via: "text", text: "Hi" });
  });
});

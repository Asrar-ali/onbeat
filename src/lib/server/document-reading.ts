import { generateText } from "ai";
import { languageModel, rankedFor, type ModelEntry } from "@/harness/router";
import { DOCUMENT_MAX_CHARS, documentKind, extractDocumentText } from "@/lib/server/document-text";
import type { ProviderCooldown } from "@/lib/server/providers";

/** The largest upload /api/document takes. */
export const UPLOAD_MAX_BYTES = 4 * 1024 * 1024;

export const NO_VISION_MESSAGE = "I can read typed documents. Photos need a vision model.";

/** What the person is told when a document can't be read. Plain words, nothing from the document. */
export const DOCUMENT_MESSAGES = {
  too_large: "That file is too big. Try a photo or a smaller file, up to 4 MB.",
  unsupported: "OnBeat can read photos, PDF, Word (.docx) and text files.",
  no_text: "I couldn't find any words in that file. If it is a scan, try a clear photo of the page.",
  no_vision: NO_VISION_MESSAGE,
  rate_limited: "That was a lot of documents. Try again in a minute.",
  unavailable: "The reading service is busy. Try again in a minute.",
  invalid_request: "That didn't upload. Choose the file again.",
} as const;
export type DocumentError = keyof typeof DOCUMENT_MESSAGES;

const IMAGE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

export type UploadKind = "image" | "pdf" | "docx" | "text";

/** What kind of file this is, from its name (the browser's type is only a hint). */
export function uploadKind(name: string): { kind: UploadKind; mediaType?: string } | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  if (ext in IMAGE_TYPES) return { kind: "image", mediaType: IMAGE_TYPES[ext] };
  const kind = documentKind(name);
  return kind ? { kind: kind === "pdf" ? "pdf" : kind === "docx" ? "docx" : "text" } : null;
}

export type ReadResult =
  | { ok: true; text: string; truncated: boolean; via: "text" | "vision" }
  | { ok: false; error: Exclude<DocumentError, "too_large" | "rate_limited" | "invalid_request"> };

/** Reads a picture or a PDF with a vision model: the words on the page, nothing added. */
export type VisionReader = (entries: ModelEntry[], bytes: Uint8Array, mediaType: string, signal?: AbortSignal) => Promise<string>;

const VISION_PROMPT =
  "Copy out all the text on this page of a letter or form, in reading order. Keep the labels of form fields and mark blanks as ____. Write only what is on the page. No comments, no summary.";

export const readWithVision: VisionReader = async (entries, bytes, mediaType, signal) => {
  let last: unknown;
  for (const entry of entries) {
    try {
      const part = mediaType.startsWith("image/") ? { type: "image" as const, image: bytes, mediaType } : { type: "file" as const, data: bytes, mediaType };
      const { text } = await generateText({
        model: languageModel(entry),
        messages: [{ role: "user", content: [{ type: "text", text: VISION_PROMPT }, part] }],
        maxOutputTokens: 4000,
        temperature: 0,
        maxRetries: 0,
        abortSignal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60_000)]) : AbortSignal.timeout(60_000),
      });
      if (text.trim()) return text;
    } catch (err) {
      last = err;
      if (signal?.aborted) break;
    }
  }
  throw last instanceof Error ? last : new Error("no vision model answered");
};

const tidy = (text: string) => text.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

/** A PDF whose text layer has fewer letters than this is a scan with a stray page number, not a typed document. */
export const MIN_PDF_TEXT_CHARS = 40;

export interface ReadOptions {
  env?: NodeJS.ProcessEnv;
  cooldown: ProviderCooldown;
  /** Only models that stay on this machine or network. */
  privateMode?: boolean;
  signal?: AbortSignal;
  vision?: VisionReader;
}

/**
 * The words of an uploaded file. Typed documents (Word, text, PDF with text) are read here, on the
 * server, with no model; photos and scanned PDFs go to the best vision model, and without one the
 * person is told only typed documents can be read. Nothing is kept or logged.
 */
export async function readUpload(name: string, bytes: Uint8Array, opts: ReadOptions): Promise<ReadResult> {
  const env = opts.env ?? process.env;
  const type = uploadKind(name);
  if (!type) return { ok: false, error: "unsupported" };

  let text = "";
  if (type.kind !== "image") {
    try {
      text = await extractDocumentText(name, bytes);
    } catch {
      // A damaged file reads the same as one with no text.
      text = "";
    }
    const thin = type.kind === "pdf" && text.replace(/\s/g, "").length < MIN_PDF_TEXT_CHARS;
    if (text && !thin) return { ok: true, text: text.slice(0, DOCUMENT_MAX_CHARS), truncated: text.length > DOCUMENT_MAX_CHARS, via: "text" };
    if (type.kind !== "pdf") return { ok: false, error: "no_text" };
  }
  const typed: ReadResult | null = text ? { ok: true, text, truncated: false, via: "text" } : null;

  // A photo, or a PDF that is only pictures of pages.
  const entries = rankedFor("vision.read", env, opts.cooldown, { needVision: true, privateMode: opts.privateMode });
  // A scan with a little stray text is better than nothing when no model can look at it.
  if (!entries.length) return typed ?? { ok: false, error: "no_vision" };
  try {
    const read = tidy(await (opts.vision ?? readWithVision)(entries, bytes, type.mediaType ?? "application/pdf", opts.signal));
    if (!read) return typed ?? { ok: false, error: "no_text" };
    return { ok: true, text: read.slice(0, DOCUMENT_MAX_CHARS), truncated: read.length > DOCUMENT_MAX_CHARS, via: "vision" };
  } catch {
    return typed ?? { ok: false, error: "unavailable" };
  }
}

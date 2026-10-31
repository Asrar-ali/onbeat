import { clientIp, isSameOrigin, json } from "@/lib/server/guard";
import { createCooldown } from "@/lib/server/providers";
import { createRateLimiter } from "@/lib/server/rate-limit";
import { DOCUMENT_MESSAGES, readUpload, UPLOAD_MAX_BYTES, type DocumentError } from "@/lib/server/document-reading";

const limiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
const cooldown = createCooldown();

const STATUS: Record<DocumentError, number> = {
  too_large: 413,
  unsupported: 415,
  no_text: 422,
  no_vision: 422,
  rate_limited: 429,
  unavailable: 503,
  invalid_request: 400,
};

const fail = (error: DocumentError) => json({ error, message: DOCUMENT_MESSAGES[error] }, STATUS[error]);

/**
 * Reads a letter or form the person uploads (photo, PDF, Word or text, up to 10 MB) and answers
 * with its words. Nothing is stored and nothing of the file or its words is logged. The proxy has
 * already checked the session, the kill switch and the quotas.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return json({ error: "forbidden" }, 403);
  if (!limiter.check(clientIp(request))) return fail("rate_limited");

  // Refuse an oversized upload before reading it into memory.
  if (Number(request.headers.get("content-length")) > UPLOAD_MAX_BYTES + 64_000) return fail("too_large");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail("invalid_request");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return fail("invalid_request");
  if (file.size > UPLOAD_MAX_BYTES) return fail("too_large");

  const result = await readUpload(file.name, new Uint8Array(await file.arrayBuffer()), {
    cooldown,
    privateMode: form.get("private") === "1",
    signal: request.signal,
  });
  if (!result.ok) return fail(result.error);
  return json({ text: result.text, truncated: result.truncated, via: result.via }, 200);
}

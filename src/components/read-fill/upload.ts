import { LIMIT_MESSAGES, refusalOf } from "@/lib/limit-messages";
import { fetchWithSession } from "@/lib/session-client";
import { resizeImage } from "./resize-image";

export const READ_ACCEPT = "image/*,.png,.jpg,.jpeg,.webp,.gif,.pdf,.docx,.txt,.md";
const MAX_BYTES = 4 * 1024 * 1024;

export type UploadResult = { ok: true; text: string; truncated: boolean; via: "text" | "vision" } | { ok: false; message: string };

const TOO_BIG = "That file is too big. Try a photo or a smaller file, up to 4 MB.";
const UNREACHABLE = "OnBeat couldn't reach the reading service. Check your connection and try again.";

/**
 * Sends a letter or form to /api/document. A photo is shrunk first (1600 px, JPEG) so an ordinary phone
 * photo fits the 4 MB the host takes. Every failure comes back as a sentence the person can act on.
 */
export async function uploadDocument(
  picked: File,
  opts: { privateMode?: boolean; resize?: (file: File) => Promise<File> } = {},
  fetchImpl?: typeof fetch,
): Promise<UploadResult> {
  const file = await (opts.resize ?? resizeImage)(picked);
  if (file.size > MAX_BYTES) return { ok: false, message: TOO_BIG };
  const form = new FormData();
  form.append("file", file);
  if (opts.privateMode) form.append("private", "1");
  let res: Response;
  try {
    res = await fetchWithSession("/api/document", { method: "POST", body: form }, fetchImpl);
  } catch {
    return { ok: false, message: UNREACHABLE };
  }
  const refusal = await refusalOf(res);
  if (refusal) return { ok: false, message: LIMIT_MESSAGES[refusal] };
  const body = (await res.json().catch(() => ({}))) as { text?: string; truncated?: boolean; via?: "text" | "vision"; message?: string; error?: string };
  if (res.ok && typeof body.text === "string" && body.text) return { ok: true, text: body.text, truncated: !!body.truncated, via: body.via ?? "text" };
  return { ok: false, message: body.message ?? "OnBeat couldn't read that file. Try another one." };
}

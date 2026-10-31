import { fetchWithSession } from "@/lib/session-client";

export const READ_ACCEPT = "image/*,.png,.jpg,.jpeg,.webp,.gif,.pdf,.docx,.txt,.md";
const MAX_BYTES = 10 * 1024 * 1024;

export type UploadResult = { ok: true; text: string; truncated: boolean; via: "text" | "vision" } | { ok: false; message: string };

const TOO_BIG = "That file is over 10 MB. Try a smaller one, or a photo of just one page.";
const UNREACHABLE = "OnBeat couldn't reach the reading service. Check your connection and try again.";

/** Sends a letter or form to /api/document. Every failure comes back as a sentence the person can act on. */
export async function uploadDocument(file: File, opts: { privateMode?: boolean } = {}, fetchImpl?: typeof fetch): Promise<UploadResult> {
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
  const body = (await res.json().catch(() => ({}))) as { text?: string; truncated?: boolean; via?: "text" | "vision"; message?: string; error?: string };
  if (res.ok && typeof body.text === "string" && body.text) return { ok: true, text: body.text, truncated: !!body.truncated, via: body.via ?? "text" };
  if (res.status === 503 && body.error === "paused") return { ok: false, message: "The helper is switched off right now. Talk and your phrases still work." };
  return { ok: false, message: body.message ?? "OnBeat couldn't read that file. Try another one." };
}

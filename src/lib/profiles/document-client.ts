import { LIMIT_MESSAGES, refusalOf } from "@/lib/limit-messages";
import { pauseOf, whenToTry } from "@/lib/limit-wording";
import { fetchWithSession } from "@/lib/session-client";
import type { DraftNote } from "./notes";

export const DOCUMENT_ACCEPT = ".txt,.md,.docx,.pdf";
const MAX_BYTES = 4 * 1024 * 1024;

/** `notSuggested`: facts in the document that were not made into notes (left out, or failing a check). */
export type DocumentResult = { ok: true; notes: DraftNote[]; truncated: boolean; notSuggested?: number; documentDate?: string | null } | { ok: false; message: string };

const MESSAGES: Record<string, string> = {
  too_large: "That file is over 4 MB. Try a shorter document.",
  unsupported: "OnBeat can read text (.txt, .md), Word (.docx) and PDF files.",
  no_text: "OnBeat couldn't find any text in that file. If it's a scan or a photo, type the notes yourself instead.",
  rate_limited: "Too many documents at once. Wait a minute and try again.",
  unavailable: "The AI service is busy. Please try again in a minute. You can still type notes yourself.",
};

/** Sends a document to /api/notes-from-document and turns every failure into a sentence the user can act on. */
export async function notesFromDocument(file: File, fetchImpl?: typeof fetch): Promise<DocumentResult> {
  if (!/\.(txt|md|docx|pdf)$/i.test(file.name)) return { ok: false, message: MESSAGES.unsupported };
  if (file.size > MAX_BYTES) return { ok: false, message: MESSAGES.too_large };
  const form = new FormData();
  form.append("file", file);
  let res: Response;
  try {
    res = await fetchWithSession("/api/notes-from-document", { method: "POST", body: form }, fetchImpl);
  } catch {
    return { ok: false, message: "OnBeat couldn't reach the AI service. Check your connection and try again." };
  }
  const refusal = await refusalOf(res);
  if (refusal) return { ok: false, message: refusal === "rate_limited" ? MESSAGES.rate_limited : `${LIMIT_MESSAGES[refusal]} You can still type notes yourself.` };
  const pause = await pauseOf(res);
  if (pause && pause.reason !== "busy") return { ok: false, message: `Reading documents is paused. Try again ${whenToTry(pause.reason, pause.retryAfterMs)}. You can still type notes yourself.` };
  const body = (await res.json().catch(() => ({}))) as { notes?: DraftNote[]; truncated?: boolean; notSuggested?: number; documentDate?: string; error?: string };
  if (!res.ok || !Array.isArray(body.notes)) return { ok: false, message: MESSAGES[body.error ?? ""] ?? MESSAGES.unavailable };
  if (body.notes.length === 0) return { ok: false, message: "No notes came out of that document. You can type notes yourself instead." };
  const notSuggested = typeof body.notSuggested === "number" && body.notSuggested > 0 ? Math.floor(body.notSuggested) : 0;
  return { ok: true, notes: body.notes, truncated: !!body.truncated, ...(notSuggested ? { notSuggested } : {}), documentDate: typeof body.documentDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.documentDate) ? body.documentDate : null };
}

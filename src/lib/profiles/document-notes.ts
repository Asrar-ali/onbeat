import type { ChatMessage } from "@/lib/suggest/prompt";
import type { FactKind } from "@/lib/types";
import { hasName, NOTE_MAX, type DraftNote } from "./notes";

export const DOCUMENT_NOTES_MAX = 40;

/**
 * What a note says its document is: "your form" or "your letter", never the file's name (a note ends up in
 * the conversation, and a file name can carry the person's name or a clinic's).
 */
export function documentLabel(fileName?: string): string {
  const name = (fileName ?? "").split(/[\\/]/).pop() ?? "";
  if (/form|application|intake|registration|questionnaire/i.test(name)) return "your form";
  if (/letter|discharge|summary|report|clinic|hospital|referral|appointment/i.test(name)) return "your letter";
  return "your document";
}
const KINDS: FactKind[] = ["about-me", "person", "place", "routine", "preference"];

export function buildDocumentMessages(text: string): ChatMessage[] {
  const prompt = [
    "A person who cannot speak uses an app that suggests replies for them in conversations. They have shared a document about themselves. Turn it into short notes the app can use.",
    "",
    "Rules:",
    '- One fact per note, written in first person as the person ("My daughter Leila studies in Toronto.").',
    `- At most ${NOTE_MAX} characters per note. Plain words.`,
    "- Only facts the document states. Never guess or add anything.",
    "- Never write a medicine, a dose or how often something is taken. Medicines are added by the person, not suggested. Leave them out, and count them as skipped.",
    '- An allergy: only if the document has a line that says the person is allergic. Write it as that line says it.',
    '- Never write a time relative to the document ("in two weeks", "next month"). Give the date it works out to, or leave the time out.',
    "- kind is one of: about-me (who they are, health, how they communicate), person (someone in their life; give their name), place (somewhere they go; give its name), routine (regular events and times), preference (likes, dislikes, usual orders).",
    "- Leave out other people's private details that aren't needed to talk with them.",
    `- At most ${DOCUMENT_NOTES_MAX} notes, most useful first.`,
    '- After the notes, one last line saying how many facts in the document you did not turn into a note: {"skipped": 3}',
    "",
    "Output format: one JSON object per line and nothing else. No markdown.",
    '{"kind": "person", "name": "Leila", "text": "Leila is my daughter."}',
    '{"kind": "place", "name": "Toronto", "text": "Leila studies in Toronto."}',
    '{"kind": "routine", "text": "I have physio on Tuesdays at 10:30."}',
    "",
    "The document:",
    '"""',
    text,
    '"""',
  ].join("\n");
  return [
    { role: "system", content: "You turn documents into short first-person notes. Follow the output format exactly." },
    { role: "user", content: prompt },
  ];
}

/** How many facts the model said it left out ({"skipped": N} on a line of its own); 0 when it didn't say. */
export function parseSkipped(output: string): number {
  for (const line of output.split("\n").reverse()) {
    const m = /\{\s*"skipped"\s*:\s*(\d{1,3})\s*\}/.exec(line);
    if (m) return Number(m[1]);
  }
  return 0;
}

/** One note per JSON line; anything else (markdown fences, bad kinds, empty text) is skipped. */
export function parseDocumentNotes(output: string): DraftNote[] {
  const notes: DraftNote[] = [];
  for (const line of output.split("\n")) {
    if (notes.length >= DOCUMENT_NOTES_MAX) break;
    const start = line.indexOf("{");
    const end = line.lastIndexOf("}");
    if (start < 0 || end < start) continue;
    let item: unknown;
    try {
      item = JSON.parse(line.slice(start, end + 1));
    } catch {
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const { kind, name, text } = item as Record<string, unknown>;
    if (!KINDS.includes(kind as FactKind) || typeof text !== "string" || !text.trim()) continue;
    const note: DraftNote = { kind: kind as FactKind, text: text.trim().slice(0, NOTE_MAX) };
    if (hasName(note.kind) && typeof name === "string" && name.trim()) note.name = name.trim().slice(0, 60);
    notes.push(note);
  }
  return notes;
}

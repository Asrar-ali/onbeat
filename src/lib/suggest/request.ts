import { contextLine } from "@/lib/context";
import type { LanguagePack } from "@/lib/language-packs/types";
import type { MemoryStore } from "@/lib/memory/store";
import type { ConversationContext } from "@/lib/types";
import type { SuggestRequestBody } from "./protocol";
import type { ValidationSources } from "./validate";

export interface HistoryTurn {
  speaker: "partner" | "user";
  text: string;
}

export interface RequestInput {
  mode: SuggestRequestBody["mode"];
  typed: string;
  partnerSaid: string;
  context: ConversationContext;
  /** The conversation apart from the line being answered, oldest first. Only the last HISTORY_TURNS are sent. */
  history?: readonly HistoryTurn[];
  /** The id of the situation pack the person picked (doctor, pharmacy, ...), if any. */
  situation?: string;
}

/** How many earlier turns the reply prompt sees (C3), and how much of each. */
export const HISTORY_TURNS = 4;
const HISTORY_CHARS = 300;

/** Clamp to what the server accepts: the start of the typed text, the end of what the partner said. */
export function clampInput<T extends { typed: string; partnerSaid: string }>(input: T): T {
  return { ...input, typed: input.typed.slice(0, 500), partnerSaid: input.partnerSaid.slice(-1000) };
}

/** The last HISTORY_TURNS turns, clamped like the current ones: the start of your lines, the end of theirs. */
export function clampHistory(history: readonly HistoryTurn[] = []): HistoryTurn[] {
  return history.slice(-HISTORY_TURNS).map(({ speaker, text }) => ({
    speaker,
    text: speaker === "user" ? text.slice(0, HISTORY_CHARS) : text.slice(-HISTORY_CHARS),
  }));
}

/**
 * Everything one suggestion request sends, and the sources its replies are
 * checked against. Shared by the app's client and the eval runner, so both
 * test the same thing.
 */
export async function buildSuggestRequest(args: {
  memory: MemoryStore;
  pack: LanguagePack;
  input: RequestInput;
  simple: boolean;
  /** The longest reply the person can take in today. It can shorten the language pack's limit, never lengthen it. */
  maxWords?: number;
}): Promise<{ body: SuggestRequestBody; sources: ValidationSources }> {
  const { memory, pack, simple } = args;
  const { mode, typed, partnerSaid, context } = clampInput(args.input);
  const history = clampHistory(args.input.history);
  const line = contextLine(context, (id) => memory.getNote(id));
  const query = `${typed} ${partnerSaid}`.trim();
  const notes = await memory.searchNotes(query, context, 8);
  const body: SuggestRequestBody = {
    mode,
    typed,
    partnerSaid,
    contextLine: line,
    notes: notes.map((n) => ({ id: n.id, text: n.text.slice(0, 300) })),
    examples: memory.styleExamples(query, 5).map((e) => e.slice(0, 200)),
    reactions: pack.reactions,
    maxWords: Math.min(args.maxWords ?? Infinity, simple ? pack.simpleMaxWords : pack.maxWords),
    history,
    ...(args.input.situation ? { pack: args.input.situation } : {}),
  };
  const sources: ValidationSources = {
    notes: new Map(notes.map((n) => [n.id, n.text])),
    partnerSaid,
    typed,
    context: line,
    history: history.map((t) => t.text).join("\n"),
    ownLines: history.filter((t) => t.speaker === "user").map((t) => t.text).join("\n"),
  };
  return { body, sources };
}

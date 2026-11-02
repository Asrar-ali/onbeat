import type { MemoryStore } from "@/lib/memory/store";
import { CLIENT_TOOL_ARGS, type ClientToolName } from "@/harness/tools/schemas";

export type ClientResult = { id: string; ok: boolean; result?: unknown };

/**
 * Runs a tool the server handed to the browser (client_tool) against the person's own memory.
 * The arguments are checked again here; a tool this browser doesn't know fails.
 */
export async function runClientTool(id: string, tool: string, args: unknown, memory: MemoryStore): Promise<ClientResult> {
  if (!(tool in CLIENT_TOOL_ARGS)) return { id, ok: false, result: "This device can't do that." };
  const parsed = CLIENT_TOOL_ARGS[tool as ClientToolName].safeParse(args);
  if (!parsed.success) return { id, ok: false, result: "Those details didn't fit." };
  try {
    switch (tool as ClientToolName) {
      case "notes.search": {
        const { query } = parsed.data as { query: string };
        // A search the agent runs for the person also looks at old conversation notes (episodes), which a reply no longer sends after 180 days.
        const notes = await memory.searchNotes(query, { now: new Date() }, 8, { oldEpisodes: true });
        return { id, ok: true, result: notes.map((n) => ({ id: n.id, kind: n.kind, text: n.text.slice(0, 1000) })) };
      }
      case "phrase.save": {
        const { text } = parsed.data as { text: string };
        const saved = await memory.addQuickPhrase(text, {});
        return { id, ok: true, result: saved ? { saved: true } : { saved: false, reason: "You already have that phrase." } };
      }
      case "notes.propose": {
        const { text, kind } = parsed.data as { text: string; kind: "person" | "place" | "routine" | "preference" | "about-me" };
        const note = { id: `n_${crypto.randomUUID()}`, kind, text, entities: [], updatedAt: Date.now() };
        await memory.upsertNote(note);
        return { id, ok: true, result: { saved: true, id: note.id } };
      }
    }
    return { id, ok: false, result: "This device can't do that." };
  } catch {
    return { id, ok: false, result: "That didn't work on this device." };
  }
}

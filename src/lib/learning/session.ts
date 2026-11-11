import { buildEpisode, sharedPartner, type EpisodeLine } from "@/harness/memory/episodes";
import type { MemoryStore } from "@/lib/memory/store";
import type { KeyValue } from "@/lib/profiles/kv";
import { editName, hasName, NOTE_MAX, noteFields } from "@/lib/profiles/notes";
import { COMMON_WORDS } from "@/lib/suggest/common-words";
import { tokenize } from "@/lib/text";
import { isFactNote, type FactNote } from "@/lib/types";
import { Batcher, type SendResult } from "./batcher";
import { postLearnBatch, type LearnResult } from "./client";
import { PendingStore } from "./pending";
import { localIsoDate } from "./prompt";
import { LEARN_LINE_MAX, LEARN_NOTES_MAX, type Proposal } from "./proposal";
import type { LearnRequest } from "./protocol";
import { LearningQueue } from "./queue";
import type { PendingSuggestion, QueuedLine, Speaker } from "./types";

export interface NewLine {
  /** Set by the caller for a line that may grow later (see growLine); otherwise made up. */
  id?: string;
  speaker: Speaker;
  text: string;
  partnerName?: string;
  placeName?: string;
}

const RELATED_PER_LINE = 3;
/** The most of one conversation's own lines kept for its episode note. */
const EPISODE_LINES_MAX = 40;

/**
 * A line's content words. Text search with typo tolerance lets everyday words ("is",
 * "your", "to") match nearly every note, which pushed the note a line was about out of
 * the few sent.
 */
export function contentWords(text: string): string {
  return tokenize(text)
    .filter((w) => !COMMON_WORDS.has(w))
    .join(" ");
}

/** The pinned about-me note, then the best matches for each line in turn, at most 9 notes in all. */
export async function relatedNotes(memory: MemoryStore, lines: QueuedLine[]): Promise<FactNote[]> {
  const picked = new Map<string, FactNote>();
  // Episode notes are a record of past conversations, not facts to change, and the service doesn't take them.
  const episodes = memory.notes().filter((n) => !isFactNote(n)).length;
  const pinnedIds = new Set(memory.notes().filter((n) => n.pinned).map((n) => n.id));
  const pinned = memory.notes().filter(isFactNote).find((n) => n.pinned);
  if (pinned) picked.set(pinned.id, pinned);
  // The person and place from the Talking with and Place lists: a line like "we close at six
  // on Saturdays" changes the place's note without naming it.
  const contextNames = new Set(lines.flatMap((l) => [l.partnerName, l.placeName]).filter((n): n is string => !!n).map((n) => n.toLowerCase()));
  for (const note of memory.notes().filter(isFactNote)) {
    const name = noteFields(note).name.toLowerCase();
    if (hasName(note.kind) && contextNames.has(name) && picked.size < LEARN_NOTES_MAX) picked.set(note.id, note);
  }
  // searchNotes always lists pinned notes first; ask for enough to leave RELATED_PER_LINE others.
  const perLine = await Promise.all(
    lines.map(async (l) => {
      const query = contentWords(l.text);
      if (!query) return [];
      const found = await memory.searchNotes(query, { now: new Date() }, RELATED_PER_LINE + pinnedIds.size + episodes);
      return found.filter(isFactNote).filter((n) => !pinnedIds.has(n.id));
    }),
  );
  for (let rank = 0; rank < RELATED_PER_LINE; rank++) {
    for (const found of perLine) {
      const note = found[rank];
      if (note && picked.size < LEARN_NOTES_MAX) picked.set(note.id, note);
    }
  }
  return [...picked.values()];
}

/** A checked proposal as the review screen shows it. An edit of a note that is gone becomes a new note. */
export function toPending(p: Proposal, lines: Map<string, QueuedLine>, memory: MemoryStore, now: number): PendingSuggestion {
  const target = p.action === "edit" && p.noteId ? memory.getNote(p.noteId) : undefined;
  const kind = target?.kind ?? p.kind;
  const name = target ? editName(target, p.name, p.text) : hasName(kind) ? (p.name ?? "") : "";
  return {
    id: `s_${crypto.randomUUID()}`,
    action: target ? "edit" : "add",
    draft: { kind, ...(name ? { name } : {}), text: p.text },
    ...(target ? { noteId: target.id, oldText: target.text } : {}),
    sources: p.lineIds.flatMap((id) => {
      const l = lines.get(id);
      return l ? [{ speaker: l.speaker, text: l.text, at: l.at, ...(l.partnerName ? { partnerName: l.partnerName } : {}) }] : [];
    }),
    createdAt: now,
  };
}

/** Learning for one open profile: lines in, suggestions out. Demos never get one. */
export class LearningSession {
  private constructor(
    private readonly queue: LearningQueue,
    readonly pending: PendingStore,
    private readonly batcher: Batcher,
    private enabled: boolean,
    private readonly now: () => number,
    private readonly memory: MemoryStore,
  ) {}

  /** The person's own lines in the conversation that is going on, for its episode note. Kept in memory only. */
  private episode: { lines: EpisodeLine[] } = { lines: [] };

  static async open(opts: {
    kv: KeyValue;
    profileId: string;
    memory: MemoryStore;
    enabled: boolean;
    post?: (body: LearnRequest) => Promise<LearnResult>;
    now?: () => number;
  }): Promise<LearningSession> {
    const now = opts.now ?? Date.now;
    const post = opts.post ?? ((body: LearnRequest) => postLearnBatch(body));
    const { memory } = opts;
    const [queue, pending] = await Promise.all([LearningQueue.open(opts.kv, opts.profileId, now), PendingStore.open(opts.kv, opts.profileId)]);

    const send = async (lines: QueuedLine[]): Promise<SendResult> => {
      const notes = await relatedNotes(memory, lines);
      const body: LearnRequest = {
        today: localIsoDate(new Date(now())),
        lines: lines.map(({ id, speaker, text, partnerName, placeName }) => ({
          id,
          speaker,
          text,
          ...(partnerName ? { partnerName } : {}),
          ...(placeName ? { placeName } : {}),
        })),
        notes: notes.map((n) => ({ id: n.id, kind: n.kind, text: n.text.slice(0, NOTE_MAX) })),
      };
      const result = await post(body);
      // A refused batch counts as sent, so its lines are dropped instead of sent forever.
      if (!result.ok) return result.retry ? "failed" : "sent";
      const byId = new Map(lines.map((l) => [l.id, l]));
      await pending.merge(
        result.proposals.map((p) => toPending(p, byId, memory, now())),
        memory.notes(),
      );
      return "sent";
    };

    return new LearningSession(queue, pending, new Batcher(queue, send), opts.enabled, now, memory);
  }

  async addLine(line: NewLine): Promise<void> {
    const text = line.text.trim().slice(0, LEARN_LINE_MAX);
    if (!this.enabled || !text) return;
    await this.queue.add({
      id: line.id ?? crypto.randomUUID(),
      speaker: line.speaker,
      text,
      at: this.now(),
      ...(line.partnerName ? { partnerName: line.partnerName.slice(0, 60) } : {}),
      ...(line.placeName ? { placeName: line.placeName.slice(0, 80) } : {}),
    });
    this.batcher.lineAdded();
    // Only what the person said themselves can become an episode note.
    if (line.speaker === "user") {
      const partnerName = line.partnerName?.slice(0, 60);
      this.episode.lines = [...this.episode.lines, { speaker: "user" as const, text, at: this.now(), ...(partnerName ? { partnerName } : {}) }].slice(-EPISODE_LINES_MAX);
    }
  }

  /**
   * The partner carried a line on after a pause, so it grew to `line.text`. A line still waiting
   * takes the whole text when it fits; otherwise (too long, already sent, or being sent) only the
   * `added` words go, as a new line, so nothing is learned twice or lost.
   */
  async growLine(line: NewLine & { id: string }, added: string): Promise<void> {
    if (!this.enabled) return;
    const text = line.text.trim();
    if (text && text.length <= LEARN_LINE_MAX && !this.batcher.isSending(line.id) && (await this.queue.replace(line.id, text))) {
      this.batcher.lineAdded();
      return;
    }
    await this.addLine({ ...line, id: undefined, text: added });
  }

  /**
   * Cloud captions corrected a line's words. A line still waiting takes the corrected text when it
   * fits; one already sent (or being sent) was learned from as it was, so nothing more goes.
   */
  async reviseLine(line: NewLine & { id: string }): Promise<void> {
    if (!this.enabled) return;
    const text = line.text.trim();
    if (text && text.length <= LEARN_LINE_MAX && !this.batcher.isSending(line.id)) await this.queue.replace(line.id, text);
  }

  /** Turning learning off empties the queue; suggestions already made stay for review. */
  async setEnabled(on: boolean): Promise<void> {
    this.enabled = on;
    if (!on) {
      this.episode = { lines: [] };
      await this.queue.clear();
    }
  }

  pageHidden(): void {
    if (this.enabled) this.batcher.pageHidden();
  }

  /**
   * The user cleared the screen for a new conversation: send its lines now, as when the page is
   * hidden, and suggest one note of what they said. Nothing is saved until they choose Keep. Learning
   * off (or off the record) has already dropped the lines, so nothing is suggested then.
   */
  async conversationEnded(): Promise<void> {
    this.pageHidden();
    const { lines } = this.episode;
    this.episode = { lines: [] };
    // If the person changed who they were talking with part way through, the note doesn't say who they told.
    await this.proposeEpisode(lines, sharedPartner(lines));
  }

  /** An Ask OnBeat session ended: suggest one note of what the person typed in it. */
  async askEnded(lines: EpisodeLine[]): Promise<void> {
    await this.proposeEpisode(lines.map((l) => ({ ...l, text: l.text.slice(0, LEARN_LINE_MAX) })));
  }

  private async proposeEpisode(lines: EpisodeLine[], partnerName?: string): Promise<void> {
    if (!this.enabled) return;
    const at = this.now();
    const draft = buildEpisode({ lines, partnerName, at });
    if (!draft) return;
    // The lines the note was made from, as said.
    const own = lines.filter((l) => draft.text.includes(l.text.trim().replace(/\s+/g, " "))).map((l) => ({ speaker: "user" as const, text: l.text, at: l.at ?? at }));
    await this.pending.merge(
      [{ id: `s_${crypto.randomUUID()}`, action: "add", draft, sources: own, createdAt: at }],
      this.memory.notes(),
    );
  }

  dispose(): void {
    this.batcher.dispose();
  }
}

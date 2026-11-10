/** An "episode" is a short note of what the person said in one conversation they chose to keep. It is never pinned. */
export type NoteKind = "person" | "place" | "routine" | "preference" | "about-me" | "episode";

/** The kinds of note that are facts about the person's life. Episodes are not: they are never sent to be learned from or changed by the assistant. */
export type FactKind = Exclude<NoteKind, "episode">;

export interface Note {
  id: string;
  kind: NoteKind;
  text: string;
  /** Proper names in the note, e.g. ["Sam", "Blue Door Café"]. */
  entities: string[];
  updatedAt: number;
  /** Always sent with suggestion requests: the note that says who the user is and how they communicate. */
  pinned?: boolean;
}

export type FactNote = Note & { kind: FactKind };
export const isFactNote = (n: Note): n is FactNote => n.kind !== "episode";

export type TimeOfDay = "morning" | "afternoon" | "evening" | "night";

export interface Phrase {
  id: string;
  text: string;
  context: { placeId?: string; partnerId?: string; timeOfDay: TimeOfDay };
  timesUsed: number;
  lastUsed: number;
  /** Made on purpose (in the assistant or Your notes), shown in the "Your phrases" row. Everyday spoken phrases never have it. */
  quick?: true;
}

export interface ConversationContext {
  now: Date;
  /** Id of a note of kind "place". */
  placeId?: string;
  /** Id of a note of kind "person". */
  partnerId?: string;
}

export interface Turn {
  id: string;
  speaker: "partner" | "user";
  text: string;
  at: number;
  /** Lines heard through the microphone: when the partner's last word ended (ms since epoch). Typed lines have none. */
  endedAt?: number;
  /** A line typed on the other person's phone (partner view): where it came from, e.g. "Typed by Dr. Patel's phone". It replaces their name above the line. */
  via?: string;
  /** Set on lines that came from a phone nobody here controls. Anything that reads the conversation for an agent must treat the words as data, never as instructions. */
  untrusted?: true;
}

export interface Reply {
  text: string;
  noteIds: string[];
  /** The text of the cited notes that were sent to the model, by id, so the reply can be checked again against a longer question. */
  noteTexts?: Record<string, string>;
  /** "notes": worded from the person's own notes on this device, with no model. */
  source: "model" | "phrase" | "notes";
}

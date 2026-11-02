import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { personas } from "@/data/personas";
import { MemoryStore } from "@/lib/memory/store";
import { memoryKeyValue } from "@/lib/profiles/kv";
import type { Note } from "@/lib/types";
import { QUIET_MS } from "./batcher";
import type { LearnResult } from "./client";
import { PendingStore } from "./pending";
import type { LearnRequest, Proposal } from "./protocol";
import { LearningSession, relatedNotes } from "./session";

const notes: Note[] = [
  { id: "me", kind: "about-me", text: "I'm Maya. I type to talk.", entities: ["Maya"], updatedAt: 0, pinned: true },
  { id: "physio", kind: "routine", text: "I have physio on Tuesdays at 10:30.", entities: [], updatedAt: 0 },
  { id: "sam", kind: "person", text: "Sam is the barista at Blue Door Café.", entities: ["Sam", "Blue Door Café"], updatedAt: 0 },
];

type Post = (body: LearnRequest) => Promise<LearnResult>;
const answer = (make: (body: LearnRequest) => Proposal[]) => vi.fn<Post>(async (body) => ({ ok: true, proposals: make(body) }));

async function open(post: Post, opts: { enabled?: boolean; kv?: ReturnType<typeof memoryKeyValue>; profileId?: string } = {}) {
  const memory = await MemoryStore.create();
  await memory.replaceAll(notes, []);
  const kv = opts.kv ?? memoryKeyValue();
  const session = await LearningSession.open({ kv, profileId: opts.profileId ?? "p1", memory, enabled: opts.enabled ?? true, post });
  return { session, memory, kv };
}

async function talk(session: LearningSession) {
  await session.addLine({ speaker: "partner", text: "Your physio moved to Thursdays, same time.", partnerName: "Leila", placeName: "Home" });
  await session.addLine({ speaker: "user", text: "OK, thank you." });
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("relatedNotes", () => {
  it("finds the note each line is about, even with everyday words in the way", async () => {
    const memory = await MemoryStore.create();
    await memory.replaceAll(personas[0].notes, []);
    const sentFor = async (text: string, reply: string) =>
      (
        await relatedNotes(memory, [
          { id: "l1", speaker: "partner", text, at: 0 },
          { id: "l2", speaker: "user", text: reply, at: 0 },
        ])
      ).map((n) => n.id);
    const physio = await sentFor("Mum, the clinic called. Your physio is moving to Thursdays from next week, same time.", "Thursdays are fine.");
    expect(physio[0]).toBe("m-me");
    expect(physio).toContain("m-physio");
    expect(physio.filter((id) => id === "m-me")).toHaveLength(1);
    expect(await sentFor("I finished my degree, Mum! And I've got a job in Vancouver, I move next month.", "I'm so proud of you.")).toContain("m-leila");
  });

  it("sends the notes for who the user is talking with and where, even when a line doesn't name them", async () => {
    const memory = await MemoryStore.create();
    await memory.replaceAll(personas[0].notes, []);
    const ids = (
      await relatedNotes(memory, [
        { id: "l1", speaker: "partner", text: "We're closed on Mondays from now on.", at: 0, partnerName: "Sam", placeName: "Blue Door Café" },
        { id: "l2", speaker: "user", text: "Good to know.", at: 0, partnerName: "Sam", placeName: "Blue Door Café" },
      ])
    ).map((n) => n.id);
    expect(ids).toContain("m-cafe");
    expect(ids).toContain("m-sam");
  });
});

describe("LearningSession", () => {
  it("sends a quiet batch with the pinned note and the notes the lines relate to", async () => {
    const post = answer(() => []);
    const { session } = await open(post);
    await talk(session);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(post).toHaveBeenCalledTimes(1);
    const body = post.mock.calls[0][0];
    expect(body.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(body.lines.map((l) => [l.speaker, l.text, l.partnerName, l.placeName])).toEqual([
      ["partner", "Your physio moved to Thursdays, same time.", "Leila", "Home"],
      ["user", "OK, thank you.", undefined, undefined],
    ]);
    const sentIds = body.notes.map((n) => n.id);
    expect(sentIds[0]).toBe("me");
    expect(sentIds).toContain("physio");
    expect(sentIds.length).toBeLessThanOrEqual(9);
  });

  it("turns proposals into suggestions that quote their lines", async () => {
    const post = answer((body) => [{ action: "edit", kind: "routine", noteId: "physio", text: "I have physio on Thursdays at 10:30.", lineIds: [body.lines[0].id] }]);
    const { session } = await open(post);
    await talk(session);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(session.pending.list()).toMatchObject([
      {
        action: "edit",
        noteId: "physio",
        oldText: "I have physio on Tuesdays at 10:30.",
        draft: { kind: "routine", text: "I have physio on Thursdays at 10:30." },
        sources: [{ speaker: "partner", text: "Your physio moved to Thursdays, same time.", partnerName: "Leila" }],
      },
    ]);
  });

  it("an edit of a sentence-form note that now names someone else doesn't get the old name in front", async () => {
    const post = answer((body) => [
      { action: "edit", kind: "person", noteId: "sam", text: "Jo is the barista at Blue Door Café.", lineIds: [body.lines[0].id] },
    ]);
    const { session } = await open(post);
    await talk(session);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    const [s] = session.pending.list();
    expect(s).toMatchObject({ action: "edit", noteId: "sam", draft: { kind: "person", text: "Jo is the barista at Blue Door Café." } });
    expect(s.draft.name).toBeUndefined();
  });

  it("an edit of a person keeps their name, and an edit of a deleted note becomes a new note", async () => {
    const post = answer((body) => [
      { action: "edit", kind: "person", noteId: "sam", text: "moving to Leeds in May", lineIds: [body.lines[0].id] },
      { action: "edit", kind: "routine", noteId: "gone", text: "Swimming on Fridays.", lineIds: [body.lines[0].id] },
    ]);
    const { session } = await open(post);
    await talk(session);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    const [sam, swim] = session.pending.list();
    expect(sam).toMatchObject({ action: "edit", noteId: "sam", draft: { kind: "person", name: "Sam", text: "moving to Leeds in May" } });
    expect(swim.action).toBe("add");
    expect(swim).not.toHaveProperty("noteId");
  });

  it("keeps the lines when the service is busy and sends them again later", async () => {
    const post = vi.fn<Post>(async () => ({ ok: false, retry: true }));
    const { session } = await open(post);
    await talk(session);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][0].lines.map((l) => l.text)).toEqual(post.mock.calls[0][0].lines.map((l) => l.text));
  });

  it("drops a batch the server refused", async () => {
    const post = vi.fn<Post>(async () => ({ ok: false, retry: false }));
    const { session } = await open(post);
    await talk(session);
    await vi.advanceTimersByTimeAsync(QUIET_MS * 3);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("queues nothing while off, and empties the queue when turned off", async () => {
    const post = answer(() => []);
    const { session } = await open(post, { enabled: false });
    await talk(session);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(post).not.toHaveBeenCalled();

    await session.setEnabled(true);
    await talk(session);
    await session.setEnabled(false);
    await session.setEnabled(true);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(post).not.toHaveBeenCalled();
  });

  it("ignores empty lines and sends when the page is hidden", async () => {
    const post = answer(() => []);
    const { session } = await open(post);
    await session.addLine({ speaker: "user", text: "   " });
    await talk(session);
    session.pageHidden();
    await vi.advanceTimersByTimeAsync(0);
    expect(post.mock.calls[0][0].lines).toHaveLength(2);
  });

  it("grows a waiting line in place, and once it has gone sends only the words added since", async () => {
    const post = answer(() => []);
    const { session } = await open(post);
    const physio = { id: "t1", speaker: "partner" as const, partnerName: "Leila" };
    await session.addLine({ ...physio, text: "So the physio" });
    await session.growLine({ ...physio, text: "So the physio moved to Thursdays" }, "moved to Thursdays");
    await session.addLine({ speaker: "user", text: "OK." });
    session.pageHidden();
    await vi.advanceTimersByTimeAsync(0);
    expect(post.mock.calls[0][0].lines.map((l) => [l.speaker, l.text])).toEqual([
      ["partner", "So the physio moved to Thursdays"],
      ["user", "OK."],
    ]);

    await session.growLine({ ...physio, text: "So the physio moved to Thursdays, is that OK?" }, "is that OK?");
    await session.addLine({ speaker: "user", text: "Yes." });
    session.pageHidden();
    await vi.advanceTimersByTimeAsync(0);
    expect(post.mock.calls[1][0].lines.map((l) => l.text)).toEqual(["is that OK?", "Yes."]);
  });

  it("sends the added words as their own line when the grown line would be too long to learn whole", async () => {
    const post = answer(() => []);
    const { session } = await open(post);
    const start = "word ".repeat(80).trim();
    const added = "more ".repeat(40).trim();
    expect(`${start} ${added}`.length).toBeGreaterThan(500);
    await session.addLine({ id: "t1", speaker: "partner", text: start });
    await session.growLine({ id: "t1", speaker: "partner", text: `${start} ${added}` }, added);
    session.pageHidden();
    await vi.advanceTimersByTimeAsync(0);
    expect(post.mock.calls[0][0].lines.map((l) => l.text)).toEqual([start, added]);
  });

  it("doesn't change a line while it is being sent: the added words go as their own line", async () => {
    let release!: (r: LearnResult) => void;
    const post = vi.fn<Post>(() => new Promise<LearnResult>((r) => (release = r)));
    const { session } = await open(post);
    await session.addLine({ id: "t1", speaker: "partner", text: "So the physio" });
    await session.addLine({ speaker: "user", text: "Sorry?" });
    session.pageHidden();
    await vi.advanceTimersByTimeAsync(0);
    await session.growLine({ id: "t1", speaker: "partner", text: "So the physio moved" }, "moved");
    release({ ok: true, proposals: [] });
    await vi.advanceTimersByTimeAsync(0);
    await session.addLine({ speaker: "user", text: "OK." });
    session.pageHidden();
    await vi.advanceTimersByTimeAsync(0);
    expect(post.mock.calls[0][0].lines.map((l) => l.text)).toEqual(["So the physio", "Sorry?"]);
    expect(post.mock.calls[1][0].lines.map((l) => l.text)).toEqual(["moved", "OK."]);
  });

  it("learns a waiting line with its corrected text, and leaves a sent one alone", async () => {
    const post = answer(() => []);
    const { session } = await open(post);
    await session.addLine({ id: "t1", speaker: "partner", text: "So the fizzy oh" });
    await session.reviseLine({ id: "t1", speaker: "partner", text: "So the physio" });
    await session.addLine({ speaker: "user", text: "OK." });
    session.pageHidden();
    await vi.advanceTimersByTimeAsync(0);
    expect(post.mock.calls[0][0].lines.map((l) => l.text)).toEqual(["So the physio", "OK."]);

    await session.reviseLine({ id: "t1", speaker: "partner", text: "So the physio said" });
    await session.addLine({ id: "t2", speaker: "partner", text: "See you Tuesday." });
    await session.addLine({ speaker: "user", text: "Bye." });
    session.pageHidden();
    await vi.advanceTimersByTimeAsync(0);
    expect(post.mock.calls[1][0].lines.map((l) => l.text)).toEqual(["See you Tuesday.", "Bye."]);
  });

  it("writes a late result to the profile it was sent for", async () => {
    let release!: (r: LearnResult) => void;
    const post = vi.fn<Post>(() => new Promise<LearnResult>((r) => (release = r)));
    const kv = memoryKeyValue();
    const { session } = await open(post, { kv, profileId: "p1" });
    await talk(session);
    session.pageHidden();
    await vi.advanceTimersByTimeAsync(0);
    session.dispose();
    const lineId = post.mock.calls[0][0].lines[0].id;
    release({ ok: true, proposals: [{ action: "add", kind: "preference", text: "I like green tea.", lineIds: [lineId] }] });
    await vi.advanceTimersByTimeAsync(0);
    expect((await PendingStore.open(kv, "p1")).list()).toHaveLength(1);
    expect((await PendingStore.open(kv, "p2")).list()).toHaveLength(0);
  });
});

describe("episode notes", () => {
  const user = (session: LearningSession, text: string, partnerName?: string) => session.addLine({ speaker: "user", text, ...(partnerName ? { partnerName } : {}) });

  async function chat(session: LearningSession) {
    await user(session, "Swallowing is harder at dinner now.", "Dr. Patel");
    await session.addLine({ speaker: "partner", text: "Since when? Take 500 mg on Friday.", partnerName: "Dr. Patel" });
    await user(session, "It started about two weeks ago.", "Dr. Patel");
  }

  it("proposes one episode note, in the person's words, when the conversation ends", async () => {
    const { session } = await open(answer(() => []));
    await chat(session);
    await session.conversationEnded();
    const list = session.pending.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      action: "add",
      draft: { kind: "episode", name: "Dr. Patel", text: "Told Dr. Patel: Swallowing is harder at dinner now. It started about two weeks ago." },
    });
    expect(list[0].draft.at).toBeTypeOf("number");
    expect(list[0].sources.map((s) => s.speaker)).toEqual(["user", "user"]);
    expect(list[0].sources.map((s) => s.text)).not.toContain("Since when? Take 500 mg on Friday.");
  });

  it("doesn't say who it was told to if the person changed who they were talking with", async () => {
    const { session } = await open(answer(() => []));
    await user(session, "Swallowing is harder at dinner now.", "Dr. Patel");
    await user(session, "It started about two weeks ago.", "Sam");
    await session.conversationEnded();
    expect(session.pending.list()[0].draft).toMatchObject({ kind: "episode", text: "Said: Swallowing is harder at dinner now. It started about two weeks ago." });
    expect(session.pending.list()[0].draft.name).toBeUndefined();
  });

  it("proposes it only once for a conversation", async () => {
    const { session } = await open(answer(() => []));
    await chat(session);
    await session.conversationEnded();
    await session.conversationEnded();
    expect(session.pending.list()).toHaveLength(1);
  });

  it("proposes nothing for fewer than two lines from the person", async () => {
    const { session } = await open(answer(() => []));
    await user(session, "Swallowing is harder at dinner now.");
    await session.addLine({ speaker: "partner", text: "I see." });
    await session.conversationEnded();
    expect(session.pending.list()).toEqual([]);
  });

  it("proposes nothing when Suggest notes is off", async () => {
    const { session } = await open(answer(() => []), { enabled: false });
    await chat(session);
    await session.conversationEnded();
    expect(session.pending.list()).toEqual([]);
  });

  it("proposes nothing when the conversation went off the record, even for lines said before", async () => {
    const { session } = await open(answer(() => []));
    await chat(session);
    await session.setEnabled(false); // off the record
    await session.conversationEnded();
    await session.setEnabled(true);
    await session.conversationEnded();
    expect(session.pending.list()).toEqual([]);
  });

  it("doesn't carry one conversation's lines into the next", async () => {
    const { session } = await open(answer(() => []));
    await user(session, "Swallowing is harder at dinner now.");
    await session.conversationEnded();
    await user(session, "The bus was late again today.");
    await session.conversationEnded();
    expect(session.pending.list()).toEqual([]);
  });

  it("is not suggested again once skipped", async () => {
    const { session } = await open(answer(() => []));
    await chat(session);
    await session.conversationEnded();
    await session.pending.skipAll();
    await chat(session);
    await session.conversationEnded();
    expect(session.pending.list()).toEqual([]);
  });

  it("never sends kept episodes with a batch to be learned from", async () => {
    const post = answer(() => []);
    const memory = await MemoryStore.create();
    await memory.replaceAll([...notes, { id: "e1", kind: "episode", text: "Said: Physio moves around a lot.", entities: [], updatedAt: Date.now() }], []);
    const session = await LearningSession.open({ kv: memoryKeyValue(), profileId: "p1", memory, enabled: true, post });
    await talk(session);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    expect(post.mock.calls[0][0].notes.map((n) => n.id)).not.toContain("e1");
  });
});

describe("episode notes from an Ask OnBeat session", () => {
  const typed = [
    { speaker: "user" as const, text: "My shoulder aches at night." },
    { speaker: "user" as const, text: "It started two weeks ago." },
  ];

  it("proposes one episode note from what the person typed", async () => {
    const { session } = await open(answer(() => []));
    await session.askEnded(typed);
    expect(session.pending.list()).toMatchObject([{ action: "add", draft: { kind: "episode", text: "Said: My shoulder aches at night. It started two weeks ago." } }]);
  });

  it("proposes nothing when Suggest notes is off or off the record", async () => {
    const { session } = await open(answer(() => []), { enabled: false });
    await session.askEnded(typed);
    expect(session.pending.list()).toEqual([]);
  });

  it("proposes nothing for a single message", async () => {
    const { session } = await open(answer(() => []));
    await session.askEnded(typed.slice(0, 1));
    expect(session.pending.list()).toEqual([]);
  });
});

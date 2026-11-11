import { describe, expect, it } from "vitest";
import { conversationReducer as r, initialConversation as s0, lastPlayedLine, PAUSED_NOTICE } from "./reducer";
import type { Reply } from "@/lib/types";

const reply = (text: string): Reply => ({ text, noteIds: [], source: "model" });

describe("conversationReducer", () => {
  it("adds partner turns and ignores blank ones", () => {
    const s1 = r(s0, { type: "partnerSaid", id: "1", text: "  What size?  ", at: 1 });
    expect(s1.turns).toEqual([{ id: "1", speaker: "partner", text: "What size?", at: 1 }]);
    expect(r(s1, { type: "partnerSaid", id: "2", text: "   ", at: 2 })).toBe(s1);
  });

  describe("a line typed on the other person's phone", () => {
    it("is a partner line labelled with where it came from, and marked untrusted so an agent treats it as data", () => {
      const s1 = r(s0, { type: "partnerSaid", id: "1", text: "Does it hurt?", at: 1, via: "Typed by Dr. Patel's phone" });
      expect(s1.turns).toEqual([{ id: "1", speaker: "partner", text: "Does it hurt?", at: 1, via: "Typed by Dr. Patel's phone", untrusted: true }]);
    });

    it("never carries on a heard line, and a heard line never carries it on", () => {
      const heard = r(s0, { type: "partnerSaid", id: "1", text: "Hello", at: 1, heard: { startedAt: 0, endedAt: 1000 }, join: true });
      const typed = r(heard, { type: "partnerSaid", id: "2", text: "Typed words", at: 2, via: "Typed on their phone" });
      expect(typed.turns.map((t) => t.text)).toEqual(["Hello", "Typed words"]);
      const after = r(typed, { type: "partnerSaid", id: "3", text: "More", at: 3, heard: { startedAt: 1500, endedAt: 2000 }, join: true });
      expect(after.turns.map((t) => t.text)).toEqual(["Hello", "Typed words", "More"]);
      expect(after.turns[2].untrusted).toBeUndefined();
    });
  });

  it("shows suggestions and marks them ready", () => {
    const s1 = r(s0, { type: "suggestions", replies: [reply("A")], reactions: [], done: false, hold: false });
    expect(s1.replies).toEqual([reply("A")]);
    expect(s1.status).toBe("ready");
  });

  describe("while the partner is talking", () => {
    const talking = r(
      r(s0, { type: "suggestions", replies: [reply("A"), reply("B"), reply("C")], reactions: [{ id: "r1", text: "Mm-hmm" }], done: true, hold: false }),
      { type: "partnerPartial", text: "So I was" },
    );

    it("keeps a full set of replies until the next set has arrived", () => {
      const streaming = r(talking, { type: "suggestions", replies: [reply("D")], reactions: [], done: false, hold: false });
      expect(streaming.replies.map((x) => x.text)).toEqual(["A", "B", "C"]);
      const arrived = r(streaming, { type: "suggestions", replies: [reply("D"), reply("E")], reactions: [], done: true, hold: false });
      expect(arrived.replies.map((x) => x.text)).toEqual(["D", "E"]);
    });

    it("keeps the quick reactions until new ones arrive", () => {
      const streaming = r(talking, { type: "suggestions", replies: [reply("D"), reply("E"), reply("F")], reactions: [], done: false, hold: false });
      expect(streaming.reactions).toEqual([{ id: "r1", text: "Mm-hmm" }]);
    });
  });

  it("holds new reactions with the replies they came with", () => {
    const s1 = r(s0, { type: "suggestions", replies: [reply("A")], reactions: [{ id: "r1", text: "Mm-hmm" }], done: true, hold: false });
    const s2 = r(s1, { type: "suggestions", replies: [reply("B")], reactions: [{ id: "r2", text: "Oh no" }], done: true, hold: true });
    expect(s2.reactions).toEqual([{ id: "r1", text: "Mm-hmm" }]);
    expect(r(s2, { type: "releaseHeld" }).reactions).toEqual([{ id: "r2", text: "Oh no" }]);
  });

  it("holds new suggestions while the user is aiming, then releases them", () => {
    const s1 = r(s0, { type: "suggestions", replies: [reply("A")], reactions: [], done: true, hold: false });
    const s2 = r(s1, { type: "suggestions", replies: [reply("B")], reactions: [], done: true, hold: true });
    expect(s2.replies).toEqual([reply("A")]);
    expect(s2.heldReplies).toEqual([reply("B")]);
    const s3 = r(s2, { type: "releaseHeld" });
    expect(s3.replies).toEqual([reply("B")]);
    expect(s3.heldReplies).toBeNull();
  });

  it("remembers when the replies on screen were asked for, through a hold and release", () => {
    const s1 = r(s0, { type: "suggestions", replies: [reply("A")], reactions: [], done: true, hold: false, askedAt: 100 });
    expect(s1.repliesAskedAt).toBe(100);
    const s2 = r(s1, { type: "suggestions", replies: [reply("B")], reactions: [], done: true, hold: true, askedAt: 200 });
    expect(s2.repliesAskedAt).toBe(100);
    expect(r(s2, { type: "releaseHeld" }).repliesAskedAt).toBe(200);
    const local = r(s1, { type: "suggestions", replies: [{ text: "Hi", noteIds: [], source: "phrase" }], reactions: [], done: false, hold: false });
    expect(local.repliesAskedAt).toBeNull();
  });

  it("does not hold when nothing is on screen yet", () => {
    const s1 = r(s0, { type: "suggestions", replies: [reply("A")], reactions: [], done: false, hold: true });
    expect(s1.replies).toEqual([reply("A")]);
  });

  it("pauses when suggestions are unavailable and recovers on the next attempt", () => {
    const s1 = r(s0, { type: "unavailable" });
    expect(s1.status).toBe("paused");
    expect(s1.notice).toBe(PAUSED_NOTICE);
    const s2 = r(s1, { type: "thinking" });
    expect(s2.notice).toBeNull();
    expect(s2.status).toBe("thinking");
  });

  it("keeps the paused notice through a speculative attempt and clears it when model replies arrive", () => {
    const s1 = r(s0, { type: "unavailable" });
    expect(r(s1, { type: "thinking", speculative: true })).toBe(s1);
    const phrase = r(s1, { type: "suggestions", replies: [{ text: "Hi", noteIds: [], source: "phrase" }], reactions: [], done: false, hold: false });
    expect(phrase.notice).toBe(PAUSED_NOTICE);
    const model = r(s1, { type: "suggestions", replies: [reply("A")], reactions: [], done: true, hold: false });
    expect(model.notice).toBeNull();
    expect(model.status).toBe("ready");
  });

  it("records spoken lines and clears matching typed text", () => {
    const s1 = r({ ...s0, typed: "Large please " }, { type: "speakStart", id: "u1", text: "Large please", at: 5 });
    expect(s1.speaking).toBe("Large please");
    expect(s1.lastSpoken).toBe("Large please");
    expect(s1.typed).toBe("");
    expect(s1.turns.at(-1)).toEqual({ id: "u1", speaker: "user", text: "Large please", at: 5 });
    const s2 = r(s1, { type: "speakEnd", text: "Large please" });
    expect(s2.speaking).toBeNull();
    expect(s2.lastSpoken).toBe("Large please");
  });

  it("keeps at most 50 turns", () => {
    let s = s0;
    for (let i = 0; i < 60; i++) s = r(s, { type: "partnerSaid", id: String(i), text: `t${i}`, at: i });
    expect(s.turns).toHaveLength(50);
    expect(s.turns[0].text).toBe("t10");
  });

  it("reset keeps the context", () => {
    const s1 = r(r(s0, { type: "setContext", placeId: "p", partnerId: "q" }), { type: "partnerSaid", id: "1", text: "Hi", at: 1 });
    const s2 = r(s1, { type: "reset" });
    expect(s2.turns).toEqual([]);
    expect(s2.placeId).toBe("p");
  });

  it("a cancelled request leaves status alone unless it was stuck thinking", () => {
    expect(r(s0, { type: "cancelled" })).toBe(s0);

    const thinking = r(s0, { type: "thinking" });
    expect(thinking.status).toBe("thinking");
    expect(r(thinking, { type: "cancelled" }).status).toBe("idle");

    const thinkingWithReplies = { ...s0, status: "thinking" as const, replies: [reply("A")] };
    expect(r(thinkingWithReplies, { type: "cancelled" }).status).toBe("ready");
  });

  it("shows the partner's words while they talk and clears them when the turn ends", () => {
    let s = r(s0, { type: "partnerPartial", text: " What size " });
    expect(s.partnerPartial).toBe("What size");
    s = r(s, { type: "partnerSaid", id: "1", text: "What size would you like?", at: 1 });
    expect(s.partnerPartial).toBe("");
    expect(s.turns.at(-1)?.text).toBe("What size would you like?");
    s = r({ ...s, partnerPartial: "Hello" }, { type: "reset" });
    expect(s.partnerPartial).toBe("");
  });

  it("attaches a note to the newest line you said with that text", () => {
    let s = r(s0, { type: "speakStart", id: "a", text: "Hello", at: 1 });
    s = r(s, { type: "speakStart", id: "b", text: "Hello", at: 2 });
    s = r(s, { type: "lineNote", text: " Hello ", note: "Said in the backup voice: yours wasn't ready in time." });
    expect(s.lineNotes).toEqual({ b: "Said in the backup voice: yours wasn't ready in time." });
  });

  it("ignores a note for a line that isn't there, and a reset clears the notes", () => {
    expect(r(s0, { type: "lineNote", text: "Nope", note: "x" })).toBe(s0);
    const s = r(r(s0, { type: "speakStart", id: "a", text: "Hi", at: 1 }), { type: "lineNote", text: "Hi", note: "x" });
    expect(r(s, { type: "reset" }).lineNotes).toEqual({});
  });
});

describe("joining the partner's pauses into one line", () => {
  const heard = (id: string, text: string, startedAt: number, endedAt: number, join = true) =>
    ({ type: "partnerSaid", id, text, at: endedAt, heard: { startedAt, endedAt }, join }) as const;
  const first = r(s0, heard("1", "So the physio", 1_000, 2_000));

  it("adds speech that starts within 3 s of the last heard line to that line", () => {
    const s = r(first, heard("2", " moved to Thursdays ", 5_000, 6_500));
    expect(s.turns).toEqual([{ id: "1", speaker: "partner", text: "So the physio moved to Thursdays", at: 2_000, endedAt: 6_500 }]);
    // Measured from the end of the line as it is now.
    const s2 = r(s, heard("3", "is that OK?", 9_400, 10_000));
    expect(s2.turns).toHaveLength(1);
    expect(s2.turns[0].text).toBe("So the physio moved to Thursdays is that OK?");
  });

  it("starts a new line when the speech starts more than 3 s after it", () => {
    const s = r(first, heard("2", "Anything else?", 5_001, 6_000));
    expect(s.turns.map((t) => t.text)).toEqual(["So the physio", "Anything else?"]);
  });

  it("starts a new line after a line from the user", () => {
    const s = r(r(first, { type: "speakStart", id: "u1", text: "Sorry?", at: 2_500 }), heard("2", "moved to Thursdays", 3_000, 4_000));
    expect(s.turns.map((t) => t.text)).toEqual(["So the physio", "Sorry?", "moved to Thursdays"]);
  });

  it("starts a new line with the setting off", () => {
    const s = r(first, heard("2", "moved to Thursdays", 3_000, 4_000, false));
    expect(s.turns.map((t) => t.text)).toEqual(["So the physio", "moved to Thursdays"]);
  });

  it("never joins a typed line, or onto one", () => {
    const typed = r(first, { type: "partnerSaid", id: "2", text: "moved to Thursdays", at: 2_100 });
    expect(typed.turns.map((t) => t.text)).toEqual(["So the physio", "moved to Thursdays"]);
    const after = r(typed, heard("3", "is that OK?", 2_200, 3_000));
    expect(after.turns.map((t) => t.text)).toEqual(["So the physio", "moved to Thursdays", "is that OK?"]);
  });

  it("starts a new line when the start of the speech is unknown", () => {
    const s = r(first, { type: "partnerSaid", id: "2", text: "moved", at: 2_500, heard: { endedAt: 2_500 }, join: true });
    expect(s.turns).toHaveLength(2);
  });

  it("never joins across a cleared conversation", () => {
    const s = r(r(first, { type: "reset" }), heard("2", "moved to Thursdays", 3_000, 4_000));
    expect(s.turns).toEqual([{ id: "2", speaker: "partner", text: "moved to Thursdays", at: 4_000, endedAt: 4_000 }]);
  });

  it("says when the words still being heard will join the last line", () => {
    const partial = (text: string, startedAt: number | undefined, join = true) => ({ type: "partnerPartial", text, startedAt, join }) as const;
    expect(r(first, partial("moved to", 3_000)).partialJoins).toBe(true);
    expect(r(first, partial("moved to", 5_500)).partialJoins).toBe(false);
    expect(r(first, partial("moved to", 3_000, false)).partialJoins).toBe(false);
    expect(r(first, partial("moved to", undefined)).partialJoins).toBe(false);
    const joining = r(first, partial("moved to", 3_000));
    expect(r(joining, partial("", 3_000)).partialJoins).toBe(false);
    expect(r(joining, heard("2", "moved to Thursdays", 3_000, 4_000)).partialJoins).toBe(false);
  });
});

describe("correcting a heard line with the cloud's text", () => {
  const heard = (id: string, text: string, startedAt: number, endedAt: number) =>
    ({ type: "partnerSaid", id, text, at: endedAt, heard: { startedAt, endedAt }, join: true }) as const;

  it("replaces the piece in the line it went into, keeping the line's id", () => {
    let s = r(s0, heard("1", "So the physio", 1_000, 2_000));
    s = r(s, heard("2", "move to Thursday", 3_000, 4_000));
    s = r(s, { type: "partnerRevised", from: "So the physio", to: "So the physio," });
    s = r(s, { type: "partnerRevised", from: "move to Thursday", to: "moved to Thursdays." });
    expect(s.turns).toEqual([{ id: "1", speaker: "partner", text: "So the physio, moved to Thursdays.", at: 2_000, endedAt: 4_000 }]);
  });

  it("corrects the newest line that holds the piece", () => {
    let s = r(s0, heard("1", "Yes", 1_000, 2_000));
    s = r(s, { type: "speakStart", id: "u1", text: "Sorry?", at: 2_500 });
    s = r(s, heard("2", "Yes", 3_000, 4_000));
    s = r(s, { type: "partnerRevised", from: "Yes", to: "Yes, please." });
    expect(s.turns.map((t) => t.text)).toEqual(["Yes", "Sorry?", "Yes, please."]);
  });

  it("ignores a correction for a line that's gone", () => {
    const s = r(r(s0, heard("1", "Hello", 1_000, 2_000)), { type: "reset" });
    expect(r(s, { type: "partnerRevised", from: "Hello", to: "Hello there." })).toBe(s);
  });

  it("puts back kept lines and picks, but never over lines that have already arrived", () => {
    const turns = [{ id: "a", speaker: "partner" as const, text: "What size?", at: 1 }];
    const restored = r(s0, { type: "restore", turns, placeId: "p", partnerId: "q" });
    expect(restored.turns).toEqual(turns);
    expect([restored.placeId, restored.partnerId]).toEqual(["p", "q"]);
    const live = r(s0, { type: "partnerSaid", id: "b", text: "Hello", at: 2 });
    expect(r(live, { type: "restore", turns, placeId: "p" })).toBe(live);
  });
});

describe("stale replies (UX-05)", () => {
  const withReplies = r(s0, { type: "suggestions", replies: [reply("A"), reply("B")], reactions: [], done: true, hold: false, askedAt: 1 });

  it("a new partner line marks the replies stale and the status thinking, keeping the same list", () => {
    const s = r(withReplies, { type: "partnerSaid", id: "1", text: "Any allergies?", at: 5 });
    expect(withReplies.status).toBe("ready");
    expect(s.stale).toBe(true);
    expect(s.status).toBe("thinking");
    expect(s.replies).toEqual(withReplies.replies);
  });

  it("a line that carries on a heard line also makes them stale", () => {
    const heard = r(withReplies, { type: "partnerSaid", id: "1", text: "Hello", at: 1, heard: { startedAt: 0, endedAt: 1000 }, join: true });
    const fresh = r(heard, { type: "suggestions", replies: [reply("C")], reactions: [], done: true, hold: false, fresh: true });
    expect(fresh.stale).toBe(false);
    const grown = r(fresh, { type: "partnerSaid", id: "2", text: "there", at: 2, heard: { startedAt: 1500, endedAt: 2000 }, join: true });
    expect(grown.stale).toBe(true);
  });

  it("with no replies on screen nothing is stale", () => {
    const s = r(s0, { type: "partnerSaid", id: "1", text: "Hi", at: 1 });
    expect(s.stale).toBe(false);
    expect(s.status).toBe("idle");
  });

  it("only replies for the current line end the staleness", () => {
    const stale = r(withReplies, { type: "partnerSaid", id: "1", text: "Any allergies?", at: 5 });
    const old = r(stale, { type: "suggestions", replies: [reply("Old")], reactions: [], done: true, hold: false, fresh: false });
    expect(old).toBe(stale);
    const now = r(stale, { type: "suggestions", replies: [reply("New")], reactions: [], done: true, hold: false, fresh: true, askedAt: 9 });
    expect(now).toMatchObject({ stale: false, status: "ready", heldReplies: null });
    expect(now.replies).toEqual([reply("New")]);
  });

  it("with the pointer over the list the new replies wait, still unchosen, and show when it leaves", () => {
    const stale = r(withReplies, { type: "partnerSaid", id: "1", text: "Any allergies?", at: 5 });
    const held = r(stale, { type: "suggestions", replies: [reply("New")], reactions: [], done: true, hold: true, fresh: true, askedAt: 9 });
    expect(held).toMatchObject({ stale: true, status: "thinking" });
    expect(held.replies).toEqual(withReplies.replies);
    const released = r(held, { type: "releaseHeld" });
    expect(released).toMatchObject({ stale: false, status: "ready" });
    expect(released.replies).toEqual([reply("New")]);
  });

  it("a release does not show held replies made for an earlier line", () => {
    const stale = r(withReplies, { type: "partnerSaid", id: "1", text: "Any allergies?", at: 5 });
    const held = r(stale, { type: "suggestions", replies: [reply("Earlier")], reactions: [], done: true, hold: true, fresh: false });
    // Replies for another line never even wait: they are dropped while stale.
    expect(held).toBe(stale);
  });

  it("stays thinking when a cancel or empty partial update arrives", () => {
    const stale = r(withReplies, { type: "partnerSaid", id: "1", text: "Any allergies?", at: 5 });
    expect(r(stale, { type: "cancelled" }).status).toBe("thinking");
    expect(r(stale, { type: "thinking" }).status).toBe("thinking");
    expect(r(stale, { type: "suggestions", replies: [], reactions: [], done: false, hold: false })).toBe(stale);
  });

  it("drops stale replies when nothing arrives for the new line", () => {
    const stale = r(withReplies, { type: "partnerSaid", id: "1", text: "Any allergies?", at: 5 });
    expect(r(stale, { type: "unavailable" })).toMatchObject({ replies: [], stale: false, status: "paused" });
    expect(r(stale, { type: "suggestions", replies: [], reactions: [], done: true, hold: false })).toMatchObject({ replies: [], stale: false, status: "idle" });
  });
});

describe("stale from the partner's first words, and sets for another line (WP2 fix round 1)", () => {
  const withReplies = r(s0, { type: "suggestions", replies: [reply("A"), reply("B")], reactions: [], done: true, hold: false });

  it("the first words of a new turn make the replies stale; the turn ending with nothing makes them current again", () => {
    const talking = r(withReplies, { type: "partnerPartial", text: "So I was" });
    expect(talking).toMatchObject({ stale: true, status: "thinking" });
    expect(r(talking, { type: "partnerPartial", text: "" })).toMatchObject({ stale: false, status: "ready" });
  });

  it("a caption revision makes them stale", () => {
    const heard = r(withReplies, { type: "partnerSaid", id: "1", text: "Do you take beta", at: 1 });
    const fresh = r(heard, { type: "suggestions", replies: [reply("C")], reactions: [], done: true, hold: false });
    expect(r(fresh, { type: "partnerRevised", from: "beta", to: "better" }).stale).toBe(true);
  });

  it("a set made for another line is ignored even when nothing is waiting", () => {
    expect(r(withReplies, { type: "suggestions", replies: [reply("Old")], reactions: [], done: true, hold: false, fresh: false })).toBe(withReplies);
  });

  it("a smaller set still arriving does not replace stale replies", () => {
    const stale = r(withReplies, { type: "partnerSaid", id: "1", text: "Any allergies?", at: 5 });
    expect(r(stale, { type: "suggestions", replies: [reply("C")], reactions: [], done: false, hold: false })).toBe(stale);
  });
});

describe("lastPlayedLine (what Show to partner may show)", () => {
  const start = (state: typeof s0, id: string, text: string) => r(state, { type: "speakStart", id, text, at: 1 });
  it("is null before anything was said", () => {
    expect(lastPlayedLine(s0)).toBeNull();
  });
  it("is not a line whose sound has not started or ended yet", () => {
    expect(lastPlayedLine(start(s0, "a", "Water, please."))).toBeNull();
  });
  it("is a line once it was said, and the newest of them", () => {
    const one = r(start(s0, "a", "Water, please."), { type: "speakConfirmed", text: "Water, please." });
    expect(lastPlayedLine(one)).toBe("Water, please.");
    const two = start(one, "b", "Thanks.");
    expect(lastPlayedLine(two)).toBe("Water, please.");
    expect(lastPlayedLine(r(two, { type: "speakConfirmed", text: "Thanks." }))).toBe("Thanks.");
  });
  it("skips a line that could not be played", () => {
    const one = r(start(s0, "a", "Water, please."), { type: "speakConfirmed", text: "Water, please." });
    const failed = r(start(one, "b", "Thanks."), { type: "speakFailed", text: "Thanks." });
    expect(lastPlayedLine(failed)).toBe("Water, please.");
  });
  it("ignores the partner's lines", () => {
    const said = r(start(s0, "a", "Hello."), { type: "speakConfirmed", text: "Hello." });
    expect(lastPlayedLine(r(said, { type: "partnerSaid", id: "p", text: "How are you?", at: 2 }))).toBe("Hello.");
  });
});

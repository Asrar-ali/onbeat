import { describe, expect, it } from "vitest";
import { buildMessages } from "./prompt";
import type { SuggestRequestBody } from "./protocol";

const body: SuggestRequestBody = {
  mode: "replies+reactions",
  typed: "large",
  partnerSaid: "What size would you like?",
  contextLine: "It is Tuesday morning. Place: Blue Door Café. Talking with: Sam.",
  notes: [{ id: "usual", text: "My usual is a large oat milk latte." }],
  examples: ["My usual, please."],
  reactions: [{ id: "ha", text: "Ha!" }],
  maxWords: 15,
};

describe("buildMessages", () => {
  it("puts everything the model needs in the user message", () => {
    const [system, user] = buildMessages(body);
    expect(system.role).toBe("system");
    expect(user.role).toBe("user");
    for (const s of ["What size would you like?", '"large"', "[usual] My usual is a large oat milk latte.", "- My usual, please.", "at most 15 words", "ha: Ha!", '{"reactions"']) {
      expect(user.content).toContain(s);
    }
  });

  it("leaves reactions out in replies mode", () => {
    const [, user] = buildMessages({ ...body, mode: "replies" });
    expect(user.content).not.toContain("reactions");
  });

  it("says when there are no notes or examples", () => {
    const [, user] = buildMessages({ ...body, notes: [], examples: [], typed: "", partnerSaid: "" });
    expect(user.content).toContain("(none)");
    expect(user.content).toContain("(nothing yet)");
  });

  it("asks for a direct answer, a detail from the notes, and an opposite or neutral answer", () => {
    const [, user] = buildMessages(body);
    expect(user.content).toContain("Reply 1 answers directly.");
    expect(user.content).toContain("Reply 2 adds one detail from a note, only if a note gives one that answers what they said.");
    // Asking for a detail when no note has one is where invented details came from.
    expect(user.content).toContain("If no note does, reply 2 is another plain answer that adds nothing new.");
    expect(user.content).not.toContain("Reply 2 answers with one detail from the notes or the conversation.");
    expect(user.content).toContain("Reply 3 gives the opposite (declining, or no) or a short neutral reply");
    expect(user.content).not.toMatch(/alternative/i);
  });

  it("keeps the neutral reply free of invented plans", () => {
    const [, user] = buildMessages(body);
    expect(user.content).toContain('"Not sure." or "One moment, please."');
    expect(user.content).toContain("It never says what they will check, do or look at.");
    expect(user.content).not.toContain("saying they will check");
  });

  it("never lets a reply contradict a note", () => {
    const [, user] = buildMessages(body);
    expect(user.content).toContain("Never contradict the notes.");
    expect(user.content).toContain("no reply may say or imply the opposite");
  });

  it("does not place the person anywhere the sources don't", () => {
    const [, user] = buildMessages(body);
    expect(user.content).toContain("where they are, what they are doing right now, what they have with them");
  });

  it("forbids anything about the person the sources don't say, with examples", () => {
    const [, user] = buildMessages(body);
    expect(user.content).toContain("what they did, have, feel, want, plan or prefer");
    expect(user.content).toContain('"Not sure yet."');
    expect(user.content).toContain('"Maybe a mocha today?"');
  });

  it("two requests with different notes and history share a prefix containing every rule", () => {
    const a = buildMessages({ ...body, history: [{ speaker: "partner", text: "Morning!" }] });
    const b = buildMessages({
      ...body,
      typed: "",
      partnerSaid: "Anything else?",
      contextLine: "It is Friday evening.",
      notes: [{ id: "bus", text: "I take the bus home." }],
      examples: [],
      history: [],
    });
    expect(a[0]).toEqual(b[0]);
    const [x, y] = [a[1].content, b[1].content];
    let n = 0;
    while (n < x.length && x[n] === y[n]) n++;
    const prefix = x.slice(0, n);
    // Every rule, the reaction list and the output format, which end the fixed part.
    const end = '{"reactions": ["id", "id"]}';
    const rules = x.slice(x.indexOf("Rules:"), x.indexOf(end) + end.length);
    expect(rules).toContain("Never contradict the notes.");
    expect(rules).toContain("ha: Ha!");
    expect(prefix.length).toBeGreaterThanOrEqual(x.indexOf(end) + end.length);
    expect(prefix).toContain(rules);
    expect(prefix).not.toContain("My usual is a large oat milk latte.");
  });

  it("history renders under the heading with They said / I said", () => {
    const [, user] = buildMessages({
      ...body,
      history: [
        { speaker: "partner", text: "Morning!" },
        { speaker: "user", text: "Morning, Sam." },
      ],
    });
    expect(user.content).toContain('Recent conversation (oldest first):\nThey said: "Morning!"\nI said: "Morning, Sam."\n');
    expect(user.content.indexOf("Recent conversation")).toBeLessThan(user.content.indexOf("The other person just said"));
    expect(buildMessages({ ...body, history: [] })[1].content).not.toContain("Recent conversation");
  });

  it("keeps all three replies on the typed meaning when the person has typed", () => {
    const [, user] = buildMessages(body);
    expect(user.content).toContain("If the person has typed something, all 3 replies keep that meaning");
  });
});

describe("buildMessages with a situation pack", () => {
  const text = (b: SuggestRequestBody) => buildMessages(b)[1].content;

  it("sets the style and words for a careful pack, after the situation line", () => {
    const t = text({ ...body, pack: "pharmacy" });
    expect(t).toContain("Setting: Pharmacy. Be careful here");
    expect(t).toContain("prescription");
    expect(t).toContain("Never name a medication, dose");
    expect(t.indexOf("Situation: It is Tuesday")).toBeLessThan(t.indexOf("Setting: Pharmacy"));
    expect(t.indexOf("Setting: Pharmacy")).toBeLessThan(t.indexOf("Notes about the person"));
  });

  it("keeps a casual pack light", () => {
    const t = text({ ...body, pack: "cafe" });
    expect(t).toContain("Setting: Café. Keep replies friendly");
    expect(t).not.toContain("Be careful here");
  });

  it("changes nothing without a pack, or with one it does not know", () => {
    expect(text(body)).not.toContain("Setting:");
    expect(text({ ...body, pack: "nope" })).toBe(text(body));
  });
});

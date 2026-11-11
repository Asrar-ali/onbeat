import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScanContext, type ScanApi, type ScanEntry } from "@/harness/input/scan-context";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { adaptation, capacityMode } from "@/harness/ability/capacity";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import type { AbilityProfile } from "@/harness/ability/types";
import { hashText, readLedger } from "@/harness/ledger/ledger";
import { memoryKeyValue } from "@/lib/profiles/kv";
import type { Note } from "@/lib/types";
import { KeywordsComposer, useWordsOpen, WordsToggle } from "./keywords-composer";
import { useCapacity } from "@/harness/ability/capacity-context";

const notes: Note[] = [
  { id: "n1", kind: "person", text: "My sister Rita lives in Thunder Bay and visits on Sundays.", entities: ["Rita"], updatedAt: 200, pinned: true },
  { id: "n2", kind: "preference", text: "I like green tea.", entities: [], updatedAt: 100 },
];

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const reply = (sentences: string[]) => new Response(JSON.stringify({ sentences }), { status: 200 });

/** The toggle and the picker as the conversation screen wires them. */
function Harness(props: Omit<React.ComponentProps<typeof KeywordsComposer>, "open">) {
  const words = useWordsOpen(useCapacity().profile.reading);
  return (
    <>
      <WordsToggle open={words.open} onToggle={words.toggle} />
      <KeywordsComposer open={words.open} {...props} />
    </>
  );
}

function setup(
  over: Partial<React.ComponentProps<typeof Harness>> = {},
  profile: AbilityProfile = DEFAULT_ABILITY,
  wrap: (ui: React.ReactElement) => React.ReactElement = (ui) => ui,
) {
  const kv = memoryKeyValue();
  const onSpeak = vi.fn((_text: string, said?: () => void): boolean | void => said?.());
  const mode = capacityMode({ profile });
  const value = { profile, mode, adaptation: adaptation(mode, profile) };
  render(
    wrap(
      <CapacityProvider value={value}>
        <Harness profileId="p1" kv={kv} notes={notes} lastPartnerLine="Where does it hurt?" onSpeak={onSpeak} {...over} />
      </CapacityProvider>,
    ),
  );
  return { kv, onSpeak, user: userEvent.setup() };
}

const openWords = async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole("button", { name: "Words" }));
const chip = (name: string) => screen.getByRole("button", { name });

describe("Words toggle", () => {
  it("is off by default and opens the picker", async () => {
    const { user } = setup();
    const toggle = screen.getByRole("button", { name: "Words" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("group", { name: "Your words" })).toBeNull();
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("group", { name: "Your words" })).toBeInTheDocument();
    await user.click(toggle);
    expect(screen.queryByRole("group", { name: "Your words" })).toBeNull();
  });

  it("is on by default for a person who reads key words", () => {
    setup({}, { ...DEFAULT_ABILITY, reading: "keywords" });
    expect(screen.getByRole("button", { name: "Words" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("group", { name: "Your words" })).toBeInTheDocument();
  });

  it("can carry its own toggle for a screen with no room beside the type box", async () => {
    const onToggle = vi.fn();
    const user = userEvent.setup();
    render(<KeywordsComposer open={false} onToggle={onToggle} profileId={null} notes={notes} onSpeak={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Words" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Words" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("group", { name: "Your words" })).toBeNull();
  });

  it("stays where the person put it", async () => {
    const { user } = setup({}, { ...DEFAULT_ABILITY, reading: "keywords" });
    await user.click(screen.getByRole("button", { name: "Words" }));
    expect(screen.queryByRole("group", { name: "Your words" })).toBeNull();
  });
});

describe("choosing words", () => {
  it("offers words from the last thing said, recent notes and everyday words", async () => {
    const { user } = setup();
    await openWords(user);
    const group = screen.getByRole("group", { name: "Your words" });
    const names = within(group).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent);
    expect(names).toEqual(expect.arrayContaining(["hurt", "Rita", "pain", "water", "no"]));
    // The other person's words come first, then the fixed everyday groups, then pinned names.
    expect(names.indexOf("hurt")).toBeLessThan(names.indexOf("yes"));
    expect(names.indexOf("pain")).toBeLessThan(names.indexOf("Rita"));
    // A note's own text is never a chip, short or long: only names are.
    expect(names).not.toContain("I like green tea");
    expect(names.some((n) => n?.startsWith("My sister"))).toBe(false);
  });

  it("picks and unpicks with the chips, and says which are picked", async () => {
    const { user } = setup();
    await openWords(user);
    await user.click(chip("pain"));
    expect(chip("pain")).toHaveAttribute("aria-pressed", "true");
    await user.click(chip("pain"));
    expect(chip("pain")).toHaveAttribute("aria-pressed", "false");
  });

  it("adds a typed word as a picked chip, up to 30 characters", async () => {
    const { user } = setup();
    await openWords(user);
    const box = screen.getByRole("textbox", { name: "Type a word" });
    expect(box).toHaveAttribute("maxlength", "30");
    await user.type(box, "wheelchair{Enter}");
    expect(chip("wheelchair")).toHaveAttribute("aria-pressed", "true");
    expect(box).toHaveValue("");
    // The same word again does not add a second chip.
    await user.type(box, "Wheelchair");
    await user.click(screen.getByRole("button", { name: "Add word" }));
    expect(screen.getAllByRole("button", { name: /^wheelchair$/i })).toHaveLength(1);
  });

  it("allows four words and no more", async () => {
    const { user } = setup();
    await openWords(user);
    for (const w of ["pain", "water", "tea", "food"]) await user.click(chip(w));
    expect(chip("sleep")).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Type a word" })).toBeDisabled();
    expect(screen.getByText("That is four words. Remove one to add another.")).toBeInTheDocument();
    await user.click(chip("food"));
    expect(chip("sleep")).toBeEnabled();
  });

  it("will not make sentences from no words", async () => {
    const { user } = setup();
    await openWords(user);
    expect(screen.getByRole("button", { name: "Make sentences" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Speak my words" })).toBeDisabled();
  });
});

describe("making and speaking sentences", () => {
  async function pick(user: ReturnType<typeof userEvent.setup>, ...words: string[]) {
    await openWords(user);
    for (const w of words) await user.click(chip(w));
  }

  it("asks the server with the words, what was said, the notes, the pack and the mode", async () => {
    fetchMock.mockResolvedValue(reply(["My arm hurts."]));
    const { user } = setup();
    await pick(user, "pain", "tea");
    await user.click(screen.getByRole("button", { name: "Make sentences" }));
    await screen.findByRole("button", { name: "My arm hurts." });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/keywords");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      keywords: ["pain", "tea"],
      lastPartnerLine: "Where does it hurt?",
      notes: [
        { id: "n1", text: "My sister Rita lives in Thunder Bay and visits on Sundays." },
        { id: "n2", text: "I like green tea." },
      ],
      pack: "en",
      mode: "full",
    });
  });

  it("speaks a tapped sentence and writes it to the ledger as keywords, drafted by the AI", async () => {
    fetchMock.mockResolvedValue(reply(["My left arm hurts at night.", "I have pain at night."]));
    const { user, onSpeak, kv } = setup();
    await pick(user, "pain", "tea");
    await user.click(screen.getByRole("button", { name: "Make sentences" }));
    await user.click(await screen.findByRole("button", { name: "I have pain at night." }));
    expect(onSpeak).toHaveBeenCalledWith("I have pain at night.", expect.any(Function));
    await waitFor(async () => expect(await readLedger("p1", kv)).toHaveLength(1));
    const [entry] = await readLedger("p1", kv);
    expect(entry).toMatchObject({ kind: "spoken", how: "keywords", aiDrafted: true, textHash: await hashText("I have pain at night.") });
  });

  it("speaks the words as they are when asked, which the AI did not draft", async () => {
    const { user, onSpeak, kv } = setup();
    await pick(user, "pain", "tea");
    await user.click(screen.getByRole("button", { name: "Speak my words" }));
    expect(onSpeak).toHaveBeenCalledWith("pain, tea", expect.any(Function));
    await waitFor(async () => expect(await readLedger("p1", kv)).toHaveLength(1));
    expect((await readLedger("p1", kv))[0]).toMatchObject({ how: "keywords", aiDrafted: false, textHash: await hashText("pain, tea") });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows the words joined as a line to speak when no sentence is safe", async () => {
    fetchMock.mockResolvedValue(reply([]));
    const { user, onSpeak } = setup();
    await pick(user, "pain", "tea");
    await user.click(screen.getByRole("button", { name: "Make sentences" }));
    expect(await screen.findByText("I could not make a safe sentence from these words. You can say them as they are.")).toBeInTheDocument();
    const line = screen.getByRole("button", { name: "pain, tea" });
    await user.click(line);
    expect(onSpeak).toHaveBeenCalledWith("pain, tea", expect.any(Function));
  });

  it("says so when the day's allowance is used up, and that the words can still be said", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "daily_cap" }), { status: 429 }));
    const { user } = setup();
    await pick(user, "pain", "tea");
    await user.click(screen.getByRole("button", { name: "Make sentences" }));
    expect(await screen.findByText(/tomorrow.*You can say your words as they are\./)).toBeInTheDocument();
    expect(screen.queryByText("Could not make sentences now. You can say your words as they are.")).toBeNull();
    expect(screen.getByRole("button", { name: "pain, tea" })).toBeInTheDocument();
  });

  it("says so when the helper is switched off", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "paused" }), { status: 503 }));
    const { user } = setup();
    await pick(user, "pain", "tea");
    await user.click(screen.getByRole("button", { name: "Make sentences" }));
    expect(await screen.findByText(/switched off.*You can say your words as they are\./)).toBeInTheDocument();
  });

  it("does the same when the server cannot be reached", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "unavailable" }), { status: 503 }));
    const { user } = setup();
    await pick(user, "pain", "tea");
    await user.click(screen.getByRole("button", { name: "Make sentences" }));
    expect(await screen.findByText("Could not make sentences now. You can say your words as they are.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "pain, tea" })).toBeInTheDocument();

    fetchMock.mockRejectedValue(new TypeError("offline"));
    await user.click(screen.getByRole("button", { name: "Make sentences" }));
    await waitFor(() => expect(screen.getByText("Could not make sentences now. You can say your words as they are.")).toBeInTheDocument());
  });

  it("clears old sentences when the words change", async () => {
    fetchMock.mockResolvedValue(reply(["My arm hurts."]));
    const { user } = setup();
    await pick(user, "pain");
    await user.click(screen.getByRole("button", { name: "Make sentences" }));
    await screen.findByRole("button", { name: "My arm hurts." });
    await user.click(chip("tea"));
    expect(screen.queryByRole("button", { name: "My arm hurts." })).toBeNull();
  });

  it("writes to the ledger only once the screen says the line was said, not when it failed to play", async () => {
    const { user, onSpeak, kv } = setup();
    // The device could not play it: the screen never calls back.
    onSpeak.mockImplementation(() => true);
    await pick(user, "pain");
    await user.click(screen.getByRole("button", { name: "Speak my words" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(await readLedger("p1", kv)).toEqual([]);
    onSpeak.mockImplementation((_t, said) => said?.());
    await user.click(screen.getByRole("button", { name: "Speak my words" }));
    await waitFor(async () => expect(await readLedger("p1", kv)).toHaveLength(1));
  });

  it("writes nothing to the ledger when nothing was said", async () => {
    const { user, onSpeak, kv } = setup();
    onSpeak.mockReturnValue(false);
    await pick(user, "pain");
    await user.click(screen.getByRole("button", { name: "Speak my words" }));
    expect(onSpeak).toHaveBeenCalledWith("pain", expect.any(Function));
    // Give a wrongly started write time to land.
    await new Promise((r) => setTimeout(r, 30));
    expect(await readLedger("p1", kv)).toEqual([]);
    onSpeak.mockImplementation((_t, said) => said?.());
    await user.click(screen.getByRole("button", { name: "Speak my words" }));
    await waitFor(async () => expect(await readLedger("p1", kv)).toHaveLength(1));
  });

  it("names the button by what it shows, also while it works", async () => {
    let finish: (r: Response) => void = () => {};
    fetchMock.mockReturnValue(new Promise<Response>((r) => (finish = r)));
    const { user } = setup();
    await pick(user, "pain");
    await user.click(screen.getByRole("button", { name: "Make sentences" }));
    const working = screen.getByRole("button", { name: "Making…" });
    expect(working).toBeDisabled();
    expect(working).not.toHaveAttribute("aria-label");
    finish(reply(["My arm hurts."]));
    expect(await screen.findByRole("button", { name: "Make sentences" })).toBeEnabled();
  });

  it("registers its controls for switch scanning and dwell, after the type box and Speak", async () => {
    const registered: ScanEntry[] = [];
    const api: ScanApi = {
      register: (e) => {
        registered.push(e);
        return () => {};
      },
      has: () => false,
      active: true,
      targetPx: 44,
    };
    const { user } = setup({}, DEFAULT_ABILITY, (ui) => <ScanContext.Provider value={api}>{ui}</ScanContext.Provider>);
    await openWords(user);
    await waitFor(() => expect(registered.some((e) => e.el.textContent === "pain")).toBe(true));
    expect(registered.every((e) => e.group === "composer")).toBe(true);
    // The toggle sits with "They said" beside the type box; the picker follows the type box and Speak.
    expect(registered.filter((e) => e.order === 0).map((e) => e.el.textContent)).toEqual(["Words"]);
    expect(registered.filter((e) => e.order !== 0).every((e) => e.order === 3)).toBe(true);
    const names = registered.map((e) => e.el.getAttribute("aria-label") ?? e.el.textContent);
    expect(names).toEqual(expect.arrayContaining(["Words", "pain", "Type a word", "Add word", "Speak my words"]));
  });

  it("keeps no record while off the record, and still speaks", async () => {
    const { user, onSpeak, kv } = setup({ record: false });
    await pick(user, "pain");
    await user.click(screen.getByRole("button", { name: "Speak my words" }));
    expect(onSpeak).toHaveBeenCalledWith("pain", expect.any(Function));
    await new Promise((r) => setTimeout(r, 30));
    expect(await readLedger("p1", kv)).toEqual([]);
  });

  it("does not write to the ledger without a profile, and still speaks", async () => {
    const { user, onSpeak, kv } = setup({ profileId: null });
    await pick(user, "pain");
    await user.click(screen.getByRole("button", { name: "Speak my words" }));
    expect(onSpeak).toHaveBeenCalledWith("pain", expect.any(Function));
    expect(await readLedger("p1", kv)).toEqual([]);
  });

  it("keeps focus order chips, then Make sentences and Speak, then the sentences", async () => {
    fetchMock.mockResolvedValue(reply(["My arm hurts.", "I have pain."]));
    const { user } = setup();
    await pick(user, "pain");
    await user.click(screen.getByRole("button", { name: "Make sentences" }));
    await screen.findByRole("button", { name: "My arm hurts." });
    const group = screen.getByRole("group", { name: "Your words" });
    const all = within(group).getAllByRole("button");
    const order = (name: string) => all.indexOf(screen.getByRole("button", { name }));
    expect(order("pain")).toBeLessThan(order("My arm hurts."));
    expect(order("Make sentences")).toBeLessThan(order("Speak my words"));
    expect(order("Speak my words")).toBeLessThan(order("My arm hurts."));
    expect(order("My arm hurts.")).toBeLessThan(order("I have pain."));
    // Sentences are a named list after the buttons.
    expect(screen.getByRole("list", { name: "Sentences" })).toBeInTheDocument();
  });

  it("sends the capacity mode, and 44 px or larger targets", async () => {
    fetchMock.mockResolvedValue(reply(["Tea."]));
    const { user } = setup({}, { ...DEFAULT_ABILITY, reading: "keywords" });
    await user.click(chip("tea"));
    await user.click(screen.getByRole("button", { name: "Make sentences" }));
    await screen.findByRole("button", { name: "Tea." });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).mode).toBe("minimal");
    for (const b of within(screen.getByRole("group", { name: "Your words" })).getAllByRole("button")) {
      // Minimal mode asks for the largest targets, 72 px.
      expect(parseInt(b.style.minHeight, 10)).toBe(72);
    }
  });
});

describe("grouped words and the always-there actions (F8)", () => {
  const labels = (group: HTMLElement) => within(group).getAllByRole("group").map((g) => g.getAttribute("aria-labelledby") && document.getElementById(g.getAttribute("aria-labelledby")!)?.textContent);

  it("shows labelled groups, the other person's words in their own row", async () => {
    const { user } = setup();
    await openWords(user);
    const group = screen.getByRole("group", { name: "Your words" });
    expect(labels(group)).toEqual(["Their words", "Answer", "Need", "Feel", "Places", "Names"]);
    expect(within(screen.getByRole("group", { name: "Feel" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["pain", "tired", "cold", "hot"]);
  });

  it("keeps the everyday words in the same place whatever was said", async () => {
    const first = setup({ lastPartnerLine: "Where does it hurt?" });
    await openWords(first.user);
    const feel = () => within(screen.getByRole("group", { name: "Feel" })).getAllByRole("button").map((b) => b.textContent);
    const before = feel();
    cleanup();
    const second = setup({ lastPartnerLine: "Would you like something to drink tonight?" });
    await openWords(second.user);
    expect(feel()).toEqual(before);
  });

  it("offers names from every note, newest first, capped at four, never the person's own name", async () => {
    const mk = (id: string, text: string, entities: string[], updatedAt: number, kind: Note["kind"] = "person"): Note => ({ id, kind, text, entities, updatedAt });
    const many = [
      mk("a", "My daughter is Maria.", ["Maria"], 500),
      mk("b", "Sam is my barista.", ["Sam"], 400),
      mk("c", "Dr Lee is my doctor.", ["Lee"], 300),
      mk("d", "Rita visits.", ["Rita"], 200),
      mk("e", "Old friend Tom.", ["Tom"], 100),
      mk("me", "I am Dave. I had a stroke.", ["Dave", "Stroke"], 600, "about-me"),
    ];
    const { user } = setup({ notes: many });
    await openWords(user);
    const names = within(screen.getByRole("group", { name: "Names" })).getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["Maria", "Sam", "Lee", "Rita"]);
  });

  it("offers a name from an unpinned note", async () => {
    const { user } = setup({ notes: [{ id: "m", kind: "person", text: "My daughter is Maria", entities: ["Maria"], updatedAt: 1 }] });
    await openWords(user);
    expect(screen.getByRole("button", { name: "Maria" })).toBeInTheDocument();
  });

  it("keeps Make sentences and Speak before the sentences in tab order, and says the chosen words to a screen reader", async () => {
    fetchMock.mockResolvedValue(reply(["My arm hurts."]));
    const { user } = setup();
    await openWords(user);
    await user.click(chip("pain"));
    await user.click(screen.getByRole("button", { name: "Make sentences" }));
    await screen.findByRole("button", { name: "My arm hurts." });
    const all = within(screen.getByRole("group", { name: "Your words" })).getAllByRole("button").map((b) => b.textContent);
    expect(all.indexOf("Make sentences")).toBeLessThan(all.indexOf("My arm hurts."));
    expect(all.indexOf("Speak my words")).toBeLessThan(all.indexOf("My arm hurts."));
    const live = document.querySelector('[aria-live="polite"].sr-only');
    expect(live).toHaveTextContent("Your words: pain");
  });

  it("puts Make sentences and Speak after the words, and says which words are chosen", async () => {
    const { user } = setup();
    await openWords(user);
    expect(screen.getAllByText("Pick up to four words.")).toHaveLength(2);
    await user.click(chip("pain"));
    await user.click(chip("water"));
    expect(screen.getAllByText(/Your words:/)[0]).toHaveTextContent("Your words: pain, water");
    const all = within(screen.getByRole("group", { name: "Your words" })).getAllByRole("button");
    const at = (n: string) => all.findIndex((b) => b.textContent === n);
    expect(at("Make sentences")).toBeGreaterThan(at("Add"));
    expect(at("Speak my words")).toBe(at("Make sentences") + 1);
  });
});

describe("Words panel stays open (UX-24)", () => {
  it("the Words button says whether it is on, and picking a chip leaves the panel open", async () => {
    const { user } = setup();
    expect(screen.getByRole("button", { name: "Words" })).toHaveAttribute("aria-pressed", "false");
    await openWords(user);
    expect(screen.getByRole("button", { name: "Words" })).toHaveAttribute("aria-pressed", "true");
    const first = within(screen.getByRole("group", { name: "Your words" })).getAllByRole("button")[0];
    await user.click(first);
    expect(screen.getByRole("group", { name: "Your words" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Words" })).toHaveAttribute("aria-pressed", "true");
    // Only the button itself closes it.
    await openWords(user);
    expect(screen.queryByRole("group", { name: "Your words" })).toBeNull();
  });
});

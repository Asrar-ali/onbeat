import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { adaptation, capacityMode } from "@/harness/ability/capacity";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import type { AbilityProfile } from "@/harness/ability/types";
import { hashText, readLedger } from "@/harness/ledger/ledger";
import { memoryKeyValue } from "@/lib/profiles/kv";
import type { Note } from "@/lib/types";
import { KeywordsComposer } from "./keywords-composer";

const notes: Note[] = [
  { id: "n1", kind: "person", text: "My sister Rita lives in Thunder Bay and visits on Sundays.", entities: ["Rita"], updatedAt: 200 },
  { id: "n2", kind: "preference", text: "I like green tea.", entities: [], updatedAt: 100 },
];

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const reply = (sentences: string[]) => new Response(JSON.stringify({ sentences }), { status: 200 });

function setup(over: Partial<React.ComponentProps<typeof KeywordsComposer>> = {}, profile: AbilityProfile = DEFAULT_ABILITY) {
  const kv = memoryKeyValue();
  const onSpeak = vi.fn();
  const mode = capacityMode({ profile });
  const value = { profile, mode, adaptation: adaptation(mode, profile) };
  render(
    <CapacityProvider value={value}>
      <KeywordsComposer profileId="p1" kv={kv} notes={notes} lastPartnerLine="Where does it hurt?" onSpeak={onSpeak} {...over} />
    </CapacityProvider>,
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
    // The other person's words come first, then names, then everyday words.
    expect(names.indexOf("hurt")).toBeLessThan(names.indexOf("Rita"));
    expect(names.indexOf("Rita")).toBeLessThan(names.indexOf("pain"));
    // A short note is a word on its own; a long one is not.
    expect(names).toContain("I like green tea");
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
    expect(onSpeak).toHaveBeenCalledWith("I have pain at night.");
    await waitFor(async () => expect(await readLedger("p1", kv)).toHaveLength(1));
    const [entry] = await readLedger("p1", kv);
    expect(entry).toMatchObject({ kind: "spoken", how: "keywords", aiDrafted: true, textHash: await hashText("I have pain at night.") });
  });

  it("speaks the words as they are when asked, which the AI did not draft", async () => {
    const { user, onSpeak, kv } = setup();
    await pick(user, "pain", "tea");
    await user.click(screen.getByRole("button", { name: "Speak my words" }));
    expect(onSpeak).toHaveBeenCalledWith("pain, tea");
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
    expect(onSpeak).toHaveBeenCalledWith("pain, tea");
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

  it("does not write to the ledger without a profile, and still speaks", async () => {
    const { user, onSpeak, kv } = setup({ profileId: null });
    await pick(user, "pain");
    await user.click(screen.getByRole("button", { name: "Speak my words" }));
    expect(onSpeak).toHaveBeenCalledWith("pain");
    expect(await readLedger("p1", kv)).toEqual([]);
  });

  it("keeps focus order chips, then sentences, then speak", async () => {
    fetchMock.mockResolvedValue(reply(["My arm hurts.", "I have pain."]));
    const { user } = setup();
    await pick(user, "pain");
    await user.click(screen.getByRole("button", { name: "Make sentences" }));
    await screen.findByRole("button", { name: "My arm hurts." });
    const group = screen.getByRole("group", { name: "Your words" });
    const all = within(group).getAllByRole("button");
    const order = (name: string) => all.indexOf(screen.getByRole("button", { name }));
    expect(order("pain")).toBeLessThan(order("My arm hurts."));
    expect(order("My arm hurts.")).toBeLessThan(order("I have pain."));
    expect(order("I have pain.")).toBeLessThan(order("Speak my words"));
    // Sentences are a named list between the chips and the speak button.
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

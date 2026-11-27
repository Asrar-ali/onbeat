import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Note, Phrase } from "@/lib/types";
import { ProfileSetup } from "./profile-setup";

const click = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));

/** Name typed, then Next to the people step, then Next to the health step. */
async function toHealth(onDone = vi.fn()) {
  render(<ProfileSetup onDone={onDone} />);
  await userEvent.type(screen.getByLabelText("What's your name?"), "Maya{Enter}");
  for (let i = 0; i < 4; i++) await click("Next");
  await click("Next");
  expect(screen.getByRole("heading", { name: "Anything a doctor or pharmacy should know?" })).toHaveFocus();
  return onDone;
}

describe("ProfileSetup first and people steps", () => {
  it("says a family member or carer can help", () => {
    render(<ProfileSetup onDone={vi.fn()} />);
    expect(screen.getByText("A family member or carer can help you fill this in.")).toBeVisible();
  });

  it("fills and appends who a person is with one tap", async () => {
    render(<ProfileSetup onDone={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Maya{Enter}");
    for (let i = 0; i < 4; i++) await click("Next");
    expect(screen.getByText(/2 or 3 people you talk to most/)).toBeVisible();
    await click("Add a person");
    for (const r of ["Wife", "Husband", "Partner", "Mum", "Dad", "Son", "Daughter", "Friend", "Carer", "Doctor", "Physio"]) {
      expect(screen.getByRole("button", { name: r })).toBeVisible();
    }
    await click("Wife");
    expect(screen.getByLabelText("Who they are to you")).toHaveValue("My wife.");
    await click("Carer");
    expect(screen.getByLabelText("Who they are to you")).toHaveValue("My wife. My carer.");
    await click("Wife");
    expect(screen.getByLabelText("Who they are to you")).toHaveValue("My wife. My carer.");
  });
});

describe("ProfileSetup health step", () => {
  it("saves an allergy and a medicine as pinned notes", async () => {
    const onDone = await toHealth();
    await userEvent.type(screen.getByLabelText("Allergic to…"), "penicillin");
    await userEvent.type(screen.getByLabelText("Medicines"), "Baclofen at night");
    await click("Next");
    expect(screen.getByRole("heading", { name: "Things you say a lot" })).toBeVisible();
    await click("Finish");
    const made: Note[] = onDone.mock.calls[0][1];
    expect(made.map((n) => [n.kind, n.text, !!n.pinned])).toEqual([
      ["about-me", "I'm Maya.", true],
      ["about-me", "I'm allergic to penicillin.", true],
      ["routine", "I take Baclofen at night.", true],
    ]);
  });

  it("toggles the allergy chips, and typing clears them", async () => {
    await toHealth();
    const none = screen.getByRole("button", { name: "No allergies" });
    const unsure = screen.getByRole("button", { name: "Not sure" });
    await userEvent.click(none);
    expect(none).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(unsure);
    expect(none).toHaveAttribute("aria-pressed", "false");
    expect(unsure).toHaveAttribute("aria-pressed", "true");
    await userEvent.type(screen.getByLabelText("Allergic to…"), "nuts");
    expect(unsure).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(none);
    expect(screen.getByLabelText("Allergic to…")).toHaveValue("");
    await userEvent.click(none);
    expect(none).toHaveAttribute("aria-pressed", "false");
  });

  it("saves No allergies as one pinned note and Not sure as none", async () => {
    const onDone = await toHealth();
    await click("No allergies");
    await click("Next");
    await click("Finish");
    expect((onDone.mock.calls[0][1] as Note[]).map((n) => n.text)).toEqual(["I'm Maya.", "I have no known allergies."]);
  });

  it("Skip leaves out what was typed and goes on", async () => {
    const onDone = await toHealth();
    await userEvent.type(screen.getByLabelText("Medicines"), "Baclofen");
    await click("Skip");
    expect(screen.getByRole("heading", { name: "Things you say a lot" })).toBeVisible();
    await click("Finish");
    expect((onDone.mock.calls[0][1] as Note[]).map((n) => n.text)).toEqual(["I'm Maya."]);
  });

  it("Back returns to people and places", async () => {
    await toHealth();
    await click("Back");
    expect(screen.getByRole("heading", { name: "Who do you talk to, and where?" })).toBeVisible();
  });
});

describe("ProfileSetup last step", () => {
  async function toLast() {
    const onDone = await toHealth();
    await click("Skip");
    return onDone;
  }

  it("has Everyday, Doctor and Pharmacy on, and shows the counts", async () => {
    await toLast();
    for (const [name, on] of [["Everyday", true], ["Doctor", true], ["Pharmacy", true], ["Physio", false], ["Shop or café", false], ["Family and friends", false]] as const) {
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", String(on));
    }
    expect(screen.getByText("14 phrases are on.")).toBeVisible();
    expect(screen.getByText(/OnBeat will remember 1 note and 14 phrases\. You can change them any time in Your notes\./)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Start talking now" })).toBeNull();
    await click("Physio");
    expect(screen.getByText("18 phrases are on.")).toBeVisible();
  });

  it("saves one pinned tone note and the chosen phrases, with no repeats", async () => {
    const onDone = await toLast();
    await click("Short and simple");
    await click("Light and funny");
    expect(screen.getByRole("button", { name: "Short and simple" })).toHaveAttribute("aria-pressed", "false");
    await click("Everyday");
    await click("Doctor");
    await click("Pharmacy");
    expect(screen.getByText("0 phrases are on.")).toBeVisible();
    await userEvent.type(screen.getByLabelText("A phrase you say a lot"), "Thank you very much{Enter}");
    await userEvent.type(screen.getByLabelText("A phrase you say a lot"), "Thank you very much.{Enter}");
    expect(screen.getByText("1 phrase is on.")).toBeVisible();
    expect(screen.getByText(/remember 2 notes and 1 phrase\./)).toBeVisible();
    await click("Finish");
    const [, made, , , phrases] = onDone.mock.calls[0] as [string, Note[], unknown, unknown, Phrase[]];
    expect(made.map((n) => [n.kind, n.text, !!n.pinned])).toEqual([
      ["about-me", "I'm Maya.", true],
      ["preference", "I like my replies light and funny.", true],
    ]);
    expect(phrases.map((p) => [p.text, p.quick])).toEqual([["Thank you very much", true]]);
  });

  it("removes a phrase you added", async () => {
    await toLast();
    await userEvent.type(screen.getByLabelText("A phrase you say a lot"), "Hello there{Enter}");
    expect(screen.getByText("15 phrases are on.")).toBeVisible();
    await click("Remove Hello there");
    expect(screen.getByText("14 phrases are on.")).toBeVisible();
  });

  it("asks about a phrase that was typed but not added", async () => {
    const onDone = await toLast();
    await userEvent.type(screen.getByLabelText("A phrase you say a lot"), "Hello there");
    await click("Finish");
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("You typed a phrase but did not add it.");
    await click("Add, then finish");
    const phrases = onDone.mock.calls[0][4] as Phrase[];
    expect(phrases).toHaveLength(15);
    expect(phrases[0].text).toBe("Hello there");
  });

  it("Start talking now on an early step saves the notes so far and no phrases", async () => {
    const onDone = vi.fn();
    render(<ProfileSetup onDone={onDone} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Maya{Enter}");
    await click("Start talking now");
    expect(onDone.mock.calls[0][4]).toEqual([]);
  });

  it("Start talking now from the health step keeps the allergy and medicine typed so far", async () => {
    const onDone = await toHealth();
    await userEvent.type(screen.getByLabelText("Allergic to…"), "penicillin");
    await click("Start talking now");
    expect((onDone.mock.calls[0][1] as Note[]).map((n) => n.text)).toEqual(["I'm Maya.", "I'm allergic to penicillin."]);
  });
});

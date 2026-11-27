import { useState } from "react";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Note } from "@/lib/types";
import { DocumentImport } from "./document-import";
import { NoteForm } from "./note-form";
import { NotesEditor } from "./notes-editor";
import { ProfileMenu } from "./profile-menu";
import { DEFAULT_VOICE } from "@/lib/voice/choices";
import type { VoiceEngine } from "@/lib/voice/engine";
import { ProfileSetup } from "./profile-setup";

describe("NoteForm", () => {
  it("needs a name for a person and saves both fields", async () => {
    const onSave = vi.fn();
    render(<NoteForm kind="person" submitLabel="Add person" onSave={onSave} />);
    const add = screen.getByRole("button", { name: "Add person" });
    expect(add).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Name"), "Sam");
    await userEvent.type(screen.getByLabelText("Who they are to you"), "My barista");
    await userEvent.click(add);
    expect(onSave).toHaveBeenCalledWith({ kind: "person", name: "Sam", text: "My barista" });
    expect(screen.getByLabelText("Name")).toHaveValue("");
  });

  it("counts the characters left, leaving room for the name", async () => {
    render(<NoteForm kind="place" submitLabel="Add place" onSave={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("Name"), "Home");
    expect(screen.getByText("294 characters left")).toBeInTheDocument();
    // Never cut silently: past the limit the count says so and Add stays off.
    await userEvent.type(screen.getByLabelText("A few words about it"), "x".repeat(300), { delay: null });
    expect(screen.getByText(/characters too long/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add place" })).toBeDisabled();
  });
});

const notes: Note[] = [
  { id: "me", kind: "about-me", text: "I'm Maya.", entities: ["Maya"], updatedAt: 1, pinned: true },
  { id: "sam", kind: "person", text: "Sam: my barista", entities: ["Sam"], updatedAt: 1 },
];

describe("NotesEditor", () => {
  it("groups notes and marks the main one", () => {
    render(<NotesEditor notes={notes} onSave={vi.fn()} onRemove={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Your notes" })).toHaveFocus();
    const about = screen.getByRole("region", { name: "About you" });
    expect(within(about).getByText("Sent with every reply")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "People" })).getByText("Sam: my barista")).toBeInTheDocument();
  });

  it("lists kept conversation notes apart, never as sent with every reply, to delete but not add", async () => {
    const onRemove = vi.fn();
    const withEpisode: Note[] = [...notes, { id: "e1", kind: "episode", text: "Told Dr. Patel: Swallowing is harder.", entities: ["Dr. Patel"], updatedAt: 1 }];
    render(<NotesEditor notes={withEpisode} onSave={vi.fn()} onRemove={onRemove} onDone={vi.fn()} />);
    const group = screen.getByRole("region", { name: "Conversations" });
    expect(within(group).getByText("Told Dr. Patel: Swallowing is harder.")).toBeInTheDocument();
    expect(within(group).queryByText("Sent with every reply")).toBeNull();
    expect(within(group).queryByRole("button", { name: /^Edit/ })).toBeNull();
    expect(within(group).queryByRole("button", { name: /^Add/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Delete: Told Dr. Patel: Swallowing is harder." }));
    await userEvent.click(within(group).getByRole("button", { name: "Delete" }));
    expect(onRemove).toHaveBeenCalledWith("e1");
  });

  it("puts focus on the heading when the last conversation note is deleted, and on the group when others remain", async () => {
    const two: Note[] = [
      ...notes,
      { id: "e1", kind: "episode", text: "Said: My knee hurts.", entities: [], updatedAt: 1 },
      { id: "e2", kind: "episode", text: "Said: My shoulder aches.", entities: [], updatedAt: 1 },
    ];
    function Harness() {
      const [list, setList] = useState(two);
      return <NotesEditor notes={list} onSave={vi.fn()} onRemove={(id) => setList((l) => l.filter((n) => n.id !== id))} onDone={vi.fn()} />;
    }
    render(<Harness />);
    for (const [text, focused] of [
      ["Said: My knee hurts.", "Conversations"],
      ["Said: My shoulder aches.", "Your notes"],
    ]) {
      await userEvent.click(screen.getByRole("button", { name: `Delete: ${text}` }));
      await userEvent.click(within(screen.getByRole("region", { name: "Conversations" })).getByRole("button", { name: "Delete" }));
      expect(screen.getByRole("heading", { name: focused })).toHaveFocus();
    }
    expect(screen.queryByRole("region", { name: "Conversations" })).toBeNull();
  });

  it("shows no Conversations group until there is one", () => {
    render(<NotesEditor notes={notes} onSave={vi.fn()} onRemove={vi.fn()} onDone={vi.fn()} />);
    expect(screen.queryByRole("region", { name: "Conversations" })).toBeNull();
  });

  it("lists a place by its name and what it is, like a person", () => {
    const withPlace: Note[] = [...notes, { id: "clinic", kind: "place", text: "Monthly ALS clinic visits", entities: ["Clinic"], updatedAt: 1 }];
    render(<NotesEditor notes={withPlace} onSave={vi.fn()} onRemove={vi.fn()} onDone={vi.fn()} />);
    expect(within(screen.getByRole("region", { name: "Places" })).getByText("Clinic: Monthly ALS clinic visits")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit: Clinic: Monthly ALS clinic visits" })).toBeInTheDocument();
  });

  it("does not repeat a name the text already starts with", () => {
    const home: Note[] = [{ id: "home", kind: "place", text: "Home is my flat on Oak Road.", entities: ["Home"], updatedAt: 1 }];
    render(<NotesEditor notes={home} onSave={vi.fn()} onRemove={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByText("Home is my flat on Oak Road.")).toBeInTheDocument();
  });

  it("edits a note in place, keeping its id and pin", async () => {
    const onSave = vi.fn();
    render(<NotesEditor notes={notes} onSave={onSave} onRemove={vi.fn()} onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Edit: Sam: my barista" }));
    const text = screen.getByLabelText("Who they are to you");
    expect(text).toHaveValue("my barista");
    await userEvent.clear(text);
    await userEvent.type(text, "the barista at Blue Door Café");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave.mock.calls[0][0]).toMatchObject({ id: "sam", text: "Sam: the barista at Blue Door Café" });
    expect(screen.getByRole("button", { name: "Edit: Sam: my barista" })).toHaveFocus();
  });

  it("asks before deleting", async () => {
    const onRemove = vi.fn();
    render(<NotesEditor notes={notes} onSave={vi.fn()} onRemove={onRemove} onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Delete: Sam: my barista" }));
    expect(onRemove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onRemove).toHaveBeenCalledWith("sam");
    expect(screen.getByRole("button", { name: "Add a person" })).toHaveFocus();
  });

  it("adds a routine", async () => {
    const onSave = vi.fn();
    render(<NotesEditor notes={notes} onSave={onSave} onRemove={vi.fn()} onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Add a routine" }));
    await userEvent.type(screen.getByLabelText("Routine"), "Physio on Tuesdays");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(onSave.mock.calls[0][0]).toMatchObject({ kind: "routine", text: "Physio on Tuesdays" });
    expect(onSave.mock.calls[0][0].pinned).toBeUndefined();
  });

  it("saves notes from a document", async () => {
    const onSave = vi.fn();
    const readDocument = vi.fn().mockResolvedValue({ ok: true, truncated: false, notes: [{ kind: "preference", text: "I love chess." }] });
    render(<NotesEditor notes={notes} onSave={onSave} onRemove={vi.fn()} onDone={vi.fn()} readDocument={readDocument} />);
    await userEvent.click(screen.getByRole("button", { name: "Add notes from a document" }));
    await userEvent.upload(screen.getByLabelText(/Choose a document/), new File(["x"], "me.txt"));
    await userEvent.click(await screen.findByLabelText("I love chess."));
    await userEvent.click(screen.getByRole("button", { name: "Keep 1 note" }));
    expect(onSave.mock.calls[0][0]).toMatchObject({ kind: "preference", text: "I love chess." });
  });
});

describe("DocumentImport", () => {
  it("shows the privacy line, starts with nothing ticked, then keeps only the ticked notes", async () => {
    const onSave = vi.fn();
    const readDocument = vi.fn().mockResolvedValue({
      ok: true,
      truncated: true,
      notes: [
        { kind: "about-me", text: "I have ALS." },
        { kind: "person", name: "Leila", text: "Leila is my daughter." },
      ],
    });
    render(<DocumentImport onSave={onSave} onCancel={vi.fn()} readDocument={readDocument} />);
    expect(screen.getByText(/sent to the AI service/)).toBeInTheDocument();
    await userEvent.upload(screen.getByLabelText(/Choose a document/), new File(["x"], "me.txt"));
    expect(await screen.findByText("The document was long, so only the first part was used.")).toBeInTheDocument();
    // UX-02: nothing is kept until the person ticks it.
    expect(screen.getAllByRole("checkbox").filter((b) => (b as HTMLInputElement).checked)).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Keep 0 notes" })).toBeDisabled();
    expect(screen.getByText("Nothing is kept until you tick it.")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Leila is my daughter."));
    await userEvent.click(screen.getByRole("button", { name: "Keep 1 note" }));
    expect(onSave).toHaveBeenCalledWith([{ kind: "person", name: "Leila", text: "Leila is my daughter." }]);
  });

  it("ticking two keeps exactly those two", async () => {
    const onSave = vi.fn();
    const notes = [
      { kind: "about-me", text: "I had a stroke." },
      { kind: "about-me", text: "My speech is slow." },
      { kind: "about-me", text: "I understand everything." },
    ];
    render(<DocumentImport onSave={onSave} onCancel={vi.fn()} readDocument={vi.fn().mockResolvedValue({ ok: true, truncated: false, notes })} />);
    await userEvent.upload(screen.getByLabelText(/Choose a document/), new File(["x"], "discharge.txt"));
    await userEvent.click(await screen.findByLabelText("I had a stroke."));
    await userEvent.click(screen.getByLabelText("I understand everything."));
    await userEvent.click(screen.getByRole("button", { name: "Keep 2 notes" }));
    expect(onSave).toHaveBeenCalledWith([notes[0], notes[2]]);
  });

  it("says where each note came from and that OnBeat wrote it, and lets the person edit it first", async () => {
    const onSave = vi.fn();
    const readDocument = vi.fn().mockResolvedValue({ ok: true, truncated: false, notSuggested: 3, documentDate: "2026-09-23", notes: [{ kind: "routine", text: "Physio twice a week." }] });
    render(<DocumentImport onSave={onSave} onCancel={vi.fn()} readDocument={readDocument} />);
    await userEvent.upload(screen.getByLabelText(/Choose a document/), new File(["x"], "discharge.txt"));
    const box = await screen.findByLabelText("Physio twice a week.");
    expect(box).not.toHaveAccessibleDescription();
    expect(screen.getByText(/OnBeat wrote these from your letter, 23 Sep 2026/)).toBeInTheDocument();
    expect(screen.getByText("3 more items were not suggested. Medicines and doses are left for you to add.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Edit: Physio twice a week." }));
    const field = screen.getByLabelText("Change this note");
    await userEvent.clear(field);
    await userEvent.type(field, "Physio on Tuesdays and Fridays.");
    await userEvent.click(screen.getByRole("button", { name: "Done changing" }));
    // Editing does not keep it: the person ticks it when it is right.
    expect(screen.getByLabelText("Physio on Tuesdays and Fridays.")).not.toBeChecked();
    await userEvent.click(screen.getByLabelText("Physio on Tuesdays and Fridays."));
    expect(screen.getByLabelText("Physio on Tuesdays and Fridays.")).toHaveAccessibleDescription("You changed this.");
    await userEvent.click(screen.getByRole("button", { name: "Keep 1 note" }));
    expect(onSave).toHaveBeenCalledWith([{ kind: "routine", text: "Physio on Tuesdays and Fridays." }]);
  });

  it("sizes Edit, Done changing, Cancel and Keep to the person's target (review I7)", async () => {
    const { CapacityProvider } = await import("@/harness/ability/capacity-context");
    const { adaptation } = await import("@/harness/ability/capacity");
    const { DEFAULT_ABILITY } = await import("@/harness/ability/profile");
    const value = { profile: DEFAULT_ABILITY, mode: "minimal" as const, adaptation: adaptation("minimal", DEFAULT_ABILITY) };
    const readDocument = vi.fn().mockResolvedValue({ ok: true, truncated: false, notes: [{ kind: "routine", text: "Physio twice a week." }] });
    render(
      <CapacityProvider value={value}>
        <DocumentImport onSave={vi.fn()} onCancel={vi.fn()} readDocument={readDocument} />
      </CapacityProvider>,
    );
    await userEvent.upload(screen.getByLabelText(/Choose a document/), new File(["x"], "d.txt"));
    const px = `${value.adaptation.targetPx}px`;
    expect(await screen.findByRole("button", { name: "Edit: Physio twice a week." })).toHaveStyle({ minHeight: px });
    expect(screen.getByRole("button", { name: "Keep 0 notes" })).toHaveStyle({ minHeight: px });
    expect(screen.getByText("Physio twice a week.")).toHaveStyle({ minHeight: `${Math.max(48, value.adaptation.targetPx)}px` });
    await userEvent.click(screen.getByRole("button", { name: "Edit: Physio twice a week." }));
    expect(screen.getByRole("button", { name: "Done changing" })).toHaveStyle({ minHeight: px });
    expect(screen.getAllByRole("button", { name: "Cancel" })[0]).toHaveStyle({ minHeight: px });
  });

  it("shows the error and lets the user try another file", async () => {
    const readDocument = vi.fn().mockResolvedValue({ ok: false, message: "OnBeat couldn't find any text in that file." });
    render(<DocumentImport onSave={vi.fn()} onCancel={vi.fn()} readDocument={readDocument} />);
    await userEvent.upload(screen.getByLabelText(/Choose a document/), new File(["x"], "scan.pdf"));
    expect(await screen.findByText("OnBeat couldn't find any text in that file.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Choose a document/)).toBeEnabled();
  });
});

describe("ProfileSetup", () => {
  it("links privacy, safety and terms on the first step as big links of their own, not words in a sentence", () => {
    render(<ProfileSetup onDone={vi.fn()} />);
    expect(screen.getByText(/Before you start/).textContent).toMatch(/not a medical device/i);
    for (const [label, href] of [["Privacy", "/privacy"], ["Safety", "/safety"], ["Terms", "/terms"]]) {
      const link = screen.getByRole("link", { name: `${label} (opens in a new tab)` });
      expect(link).toHaveAttribute("href", href);
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveClass("min-h-12");
    }
  });

  it("leaves the suggested-notes sentence out of the last step: it belongs to the first-Listen sheet", async () => {
    render(<ProfileSetup onDone={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Priya{Enter}");
    for (let i = 0; i < 4; i++) await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.queryByText(/OnBeat can suggest notes from your conversations/)).toBeNull();
  });

  it("says why Next is off, beside the name, and when the name is as long as it can be", async () => {
    render(<ProfileSetup onDone={vi.fn()} />);
    const name = screen.getByLabelText("What's your name?");
    expect(name).toHaveAccessibleDescription("Type your name to continue.");
    await userEvent.type(name, "x".repeat(60));
    expect(name).toHaveAccessibleDescription("40 letters at most.");
  });

  it("offers Start talking now as one quiet link on every step but the last, where Finish does the same", async () => {
    render(<ProfileSetup onDone={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Priya{Enter}");
    expect(screen.getByRole("button", { name: "Start talking now" })).toBeInTheDocument();
    for (let i = 0; i < 6; i++) await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { name: "Things you say a lot" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Start talking now" })).toBeNull();
  });

  it("asks before leaving the people step drops a person who was typed but not added, and adds them if asked", async () => {
    const onDone = vi.fn();
    render(<ProfileSetup onDone={onDone} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Maya{Enter}");
    for (let i = 0; i < 4; i++) await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Add a person" }));
    await userEvent.type(screen.getByLabelText("Name", { selector: "#person-name" }), "Dr Patel");
    await userEvent.type(screen.getByLabelText("Who they are to you"), "my doctor");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("alert")).toHaveTextContent("You typed Dr Patel but did not add it.");
    await userEvent.click(screen.getByRole("button", { name: "Add, then continue" }));
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(onDone.mock.calls[0][1].map((n: Note) => n.text)).toEqual(["I'm Maya.", "Dr Patel: my doctor"]);
  });

  it("can finish without a typed-but-not-added place", async () => {
    const onDone = vi.fn();
    render(<ProfileSetup onDone={onDone} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Maya{Enter}");
    for (let i = 0; i < 4; i++) await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Add a place" }));
    await userEvent.type(screen.getByLabelText("Name", { selector: "#place-name" }), "Clinic");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Continue without adding" }));
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(onDone.mock.calls[0][1].map((n: Note) => n.text)).toEqual(["I'm Maya."]);
  });

  it("shows the person and place forms one at a time, from a button", async () => {
    render(<ProfileSetup onDone={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Maya{Enter}");
    for (let i = 0; i < 4; i++) await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.queryByLabelText("Who they are to you")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add a person" }));
    expect(screen.getByText("Type a name, then press Add person.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add person" })).toBeDisabled();
    expect(screen.queryByLabelText("A few words about it")).toBeNull();
  });

  it("walks through the steps and builds the notes", async () => {
    const onDone = vi.fn();
    render(<ProfileSetup onDone={onDone} onDemo={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    await userEvent.type(screen.getByLabelText("What's your name?"), "  Maya {Enter}");
    expect(screen.getByRole("heading", { name: "Tell OnBeat about you" })).toHaveFocus();
    await userEvent.type(screen.getByLabelText("About you"), "I type to talk.");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Add a person" }));
    await userEvent.type(screen.getByLabelText("Name", { selector: "#person-name" }), "Sam");
    await userEvent.type(screen.getByLabelText("Who they are to you"), "my barista");
    await userEvent.click(screen.getByRole("button", { name: "Add person" }));
    expect(screen.getByText("Sam: my barista")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    const [name, made] = onDone.mock.calls[0];
    expect(name).toBe("Maya");
    expect(made.map((n: Note) => n.text)).toEqual(["I'm Maya. I type to talk.", "Sam: my barista"]);
    expect(made[0].pinned).toBe(true);
  });

  it("keeps notes from a document", async () => {
    const onDone = vi.fn();
    const readDocument = vi.fn().mockResolvedValue({ ok: true, truncated: false, notes: [{ kind: "routine", text: "Physio on Tuesdays." }] });
    render(<ProfileSetup onDone={onDone} readDocument={readDocument} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Tom{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Start from a document" }));
    await userEvent.upload(screen.getByLabelText(/Choose a document/), new File(["x"], "me.txt"));
    await userEvent.click(await screen.findByLabelText("Physio on Tuesdays."));
    await userEvent.click(screen.getByRole("button", { name: "Keep 1 note" }));
    expect(screen.getByText("1 note from your document will be added.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(onDone.mock.calls[0][1].map((n: Note) => n.text)).toEqual(["I'm Tom.", "Physio on Tuesdays."]);
  });

  it("ignores a second tap on Finish while saving", async () => {
    let finish: () => void = () => {};
    const onDone = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(<ProfileSetup onDone={onDone} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Tom{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    const done = screen.getByRole("button", { name: "Finish" });
    await userEvent.click(done);
    await userEvent.click(done);
    expect(onDone).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(done).toBeEnabled();
  });

  it("goes back without losing what was typed", async () => {
    render(<ProfileSetup onDone={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Tom");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByLabelText("What's your name?")).toHaveValue("Tom");
    expect(screen.queryByRole("button", { name: "Try a demo first" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  });

  it("asks for a voice as step 5 of 8 and saves it with the profile", async () => {
    const onDone = vi.fn();
    render(<ProfileSetup onDone={onDone} voiceMode="natural" voiceProgress={100} voice={null} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Tom");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: /^Skip/ }));
    expect(screen.getByRole("heading", { name: "How should your voice sound?" })).toHaveFocus();
    expect(screen.getByText("Step 5 of 8")).toBeVisible();
    await userEvent.click(screen.getByRole("radio", { name: "Male" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(onDone).toHaveBeenCalledWith("Tom", expect.any(Array), { gender: "male", accent: "american", style: "deep", speed: "normal", v: 2 }, undefined, expect.any(Array));
  });

  it("keeps the default voice on Skip", async () => {
    const onDone = vi.fn();
    render(<ProfileSetup onDone={onDone} voiceMode="natural" voiceProgress={100} voice={null} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Maya");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: /^Skip/ }));
    await userEvent.click(screen.getByRole("radio", { name: "Male" }));
    await userEvent.click(screen.getByRole("button", { name: /^Skip/ }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    await userEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(onDone.mock.calls[0][2]).toEqual(DEFAULT_VOICE);
  });

  it("stops a playing sample when leaving the voice step", async () => {
    const voice = { sample: vi.fn(() => new Promise<void>(() => {})), stop: vi.fn() } as unknown as VoiceEngine & { stop: ReturnType<typeof vi.fn> };
    const onCancel = vi.fn();
    render(<ProfileSetup onDone={vi.fn()} onCancel={onCancel} voiceMode="natural" voiceProgress={100} voice={voice} />);
    await userEvent.type(screen.getByLabelText("What's your name?"), "Tom");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(screen.getByRole("button", { name: /^Skip/ }));
    for (const leave of ["Back", "Skip", "Next"]) {
      await userEvent.click(screen.getByRole("button", { name: "Play a sample" }));
      voice.stop.mockClear();
      await userEvent.click(screen.getByRole("button", { name: leave }));
      expect(voice.stop).toHaveBeenCalled();
      // Back to the voice step.
      await userEvent.click(screen.getByRole("button", { name: leave === "Back" ? "Next" : "Back" }));
    }
    await userEvent.click(screen.getByRole("button", { name: "Play a sample" }));
    voice.stop.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(voice.stop).toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalled();
  });
});

describe("ProfileMenu", () => {
  const profiles = [
    { id: "a", name: "Maya", createdAt: 1 },
    { id: "b", name: "Tom", createdAt: 2 },
  ];
  const handlers = () => ({
    onSwitch: vi.fn(),
    onNotes: vi.fn(),
    onNew: vi.fn(),
    onExport: vi.fn(),
    onImport: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(),
    onDemo: vi.fn(),
  });

  it("shows how many suggested notes wait, and opens them", async () => {
    const h = handlers();
    const onSuggestions = vi.fn();
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} suggestionCount={3} onSuggestions={onSuggestions} {...h} />);
    const toggle = screen.getByRole("button", { name: "Maya, 3 suggested notes" });
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole("button", { name: "Suggested notes (3)" }));
    expect(onSuggestions).toHaveBeenCalled();
  });

  it("offers Settings when asked, as on phones", async () => {
    const onSettings = vi.fn();
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} {...handlers()} compact onSettings={onSettings} />);
    await userEvent.click(screen.getByRole("button", { name: "Maya" }));
    await userEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(onSettings).toHaveBeenCalled();
  });

  it("offers New conversation when asked, as on phones, and asks before clearing", async () => {
    const onNewConversation = vi.fn();
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} {...handlers()} compact onSettings={vi.fn()} onNewConversation={onNewConversation} />);
    const toggle = screen.getByRole("button", { name: "Maya" });
    await userEvent.click(toggle);
    await userEvent.click(screen.getByRole("button", { name: "New conversation" }));
    expect(screen.getByText("Clear this conversation? It's only kept in this tab for 15 minutes, in case the page reloads.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onNewConversation).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "New conversation" })).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "New conversation" }));
    await userEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(onNewConversation).toHaveBeenCalled();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("leaves New conversation out unless asked", async () => {
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} {...handlers()} compact onSettings={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Maya" }));
    expect(screen.queryByRole("button", { name: "New conversation" })).toBeNull();
  });

  it("opens as a sheet from the bottom on phones, and closes on Escape", async () => {
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} {...handlers()} compact onSettings={vi.fn()} />);
    const toggle = screen.getByRole("button", { name: "Maya" });
    await userEvent.click(toggle);
    const sheet = screen.getByRole("dialog", { name: "Maya" });
    expect(sheet).toHaveClass("sheet-bottom");
    expect(within(sheet).getByRole("button", { name: "Your notes" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "Your notes" })).toBeNull();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveFocus();
  });

  it("names the button plainly with nothing to review", async () => {
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} suggestionCount={0} onSuggestions={vi.fn()} {...handlers()} />);
    await userEvent.click(screen.getByRole("button", { name: "Maya" }));
    expect(screen.getByRole("button", { name: "Suggested notes" })).toBeInTheDocument();
  });

  it("switches profile and closes", async () => {
    const h = handlers();
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} {...h} />);
    const toggle = screen.getByRole("button", { name: "Maya" });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(screen.getByRole("button", { name: "Switch to Tom" }));
    expect(h.onSwitch).toHaveBeenCalledWith("b");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("renames", async () => {
    const h = handlers();
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} {...h} />);
    await userEvent.click(screen.getByRole("button", { name: "Maya" }));
    await userEvent.click(screen.getByRole("button", { name: "Rename" }));
    const field = screen.getByLabelText("Profile name");
    await userEvent.clear(field);
    await userEvent.type(field, "Maya L{Enter}");
    expect(h.onRename).toHaveBeenCalledWith("Maya L");
  });

  it("confirms before deleting", async () => {
    const h = handlers();
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} {...h} />);
    await userEvent.click(screen.getByRole("button", { name: "Maya" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete this profile" }));
    expect(screen.getByText(/Export first/)).toBeInTheDocument();
    expect(h.onDelete).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete Maya" }));
    expect(h.onDelete).toHaveBeenCalled();
  });

  it.each([
    ["on phones", true],
    ["on laptops", false],
  ])("goes back to the list on Escape while renaming or deleting, %s", async (_, compact) => {
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} {...handlers()} compact={compact} onSettings={vi.fn()} />);
    const toggle = screen.getByRole("button", { name: "Maya" });
    await userEvent.click(toggle);
    for (const step of ["Rename", "Delete this profile"]) {
      await userEvent.click(screen.getByRole("button", { name: step }));
      expect(screen.queryByRole("button", { name: "Your notes" })).toBeNull();
      await userEvent.keyboard("{Escape}");
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByRole("button", { name: step })).toHaveFocus();
    }
    await userEvent.keyboard("{Escape}");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveFocus();
  });

  it("closes on Escape and returns focus", async () => {
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} {...handlers()} />);
    const toggle = screen.getByRole("button", { name: "Maya" });
    await userEvent.click(toggle);
    await userEvent.keyboard("{Escape}");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveFocus();
  });

  it("imports a file", async () => {
    const h = handlers();
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} {...h} />);
    await userEvent.click(screen.getByRole("button", { name: "Maya" }));
    const file = new File(["{}"], "onbeat-maya.json", { type: "application/json" });
    await userEvent.upload(screen.getByLabelText("Import a profile"), file);
    expect(h.onImport).toHaveBeenCalledWith(file);
  });

  it("offers setup and saved profiles in a demo", async () => {
    const h = handlers();
    render(<ProfileMenu profiles={profiles} activeId="a" demoName="Aisha" {...h} />);
    await userEvent.click(screen.getByRole("button", { name: "Demo: Aisha" }));
    expect(screen.getByRole("button", { name: "Switch to Maya" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Your notes" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Set up your own profile" }));
    expect(h.onNew).toHaveBeenCalled();
  });

  it("shows the voice and opens the voice screen", async () => {
    const h = handlers();
    const onVoice = vi.fn();
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} voiceLabel="Male, American, calm" onVoice={onVoice} {...h} />);
    await userEvent.click(screen.getByRole("button", { name: "Maya" }));
    await userEvent.click(screen.getByRole("button", { name: "Voice: Male, American, calm" }));
    expect(onVoice).toHaveBeenCalled();
  });

  it("has no voice item in a demo", async () => {
    render(<ProfileMenu profiles={profiles} activeId="a" demoName="Aisha" voiceLabel="Male, American, calm" onVoice={vi.fn()} {...handlers()} />);
    await userEvent.click(screen.getByRole("button", { name: "Demo: Aisha" }));
    expect(screen.queryByRole("button", { name: /^Voice:/ })).toBeNull();
  });

  it("offers Your record only when given a handler", async () => {
    const h = handlers();
    const onRecord = vi.fn();
    const { unmount } = render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} {...h} />);
    await userEvent.click(screen.getByRole("button", { name: "Maya" }));
    expect(screen.queryByRole("button", { name: "Your record" })).toBeNull();
    unmount();
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} {...h} onRecord={onRecord} />);
    await userEvent.click(screen.getByRole("button", { name: "Maya" }));
    await userEvent.click(screen.getByRole("button", { name: "Your record" }));
    expect(onRecord).toHaveBeenCalled();
  });

  it("offers Scripts only when given a handler, and opens it", async () => {
    const h = handlers();
    const onScripts = vi.fn();
    const { unmount } = render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} {...h} />);
    await userEvent.click(screen.getByRole("button", { name: "Maya" }));
    expect(screen.queryByRole("button", { name: "Scripts" })).toBeNull();
    unmount();
    render(<ProfileMenu profiles={profiles} activeId="a" demoName={null} {...h} onScripts={onScripts} />);
    await userEvent.click(screen.getByRole("button", { name: "Maya" }));
    await userEvent.click(screen.getByRole("button", { name: "Scripts" }));
    expect(onScripts).toHaveBeenCalled();
  });
});

describe("DocumentImport source line", () => {
  it("says the date was not found rather than using today's, and says your form", async () => {
    const readDocument = vi.fn().mockResolvedValue({ ok: true, truncated: false, documentDate: null, notes: [{ kind: "routine", text: "Physio twice a week." }] });
    render(<DocumentImport onSave={vi.fn()} onCancel={vi.fn()} readDocument={readDocument} />);
    await userEvent.upload(screen.getByLabelText(/Choose a document/), new File(["x"], "intake-form.txt"));
    expect(await screen.findByLabelText("Physio twice a week.")).toBeInTheDocument();
    expect(screen.getByText(/OnBeat wrote these from your form, date not found/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("intake-form");
  });
});

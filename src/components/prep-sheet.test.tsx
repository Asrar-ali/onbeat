import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PrepSheet, prepSheetText } from "./prep-sheet";

const sheet = {
  questions: ["Can I walk further?", "Is swallowing harder at dinner normal?"],
  medications: ["baclofen 10 mg"],
  changes: ["Swallowing is harder at dinner."],
};

describe("PrepSheet", () => {
  it("lists the questions, the medications from the notes and what changed, each under a heading", () => {
    render(<PrepSheet sheet={sheet} title="Visit with Dr. Patel" />);
    expect(screen.getByRole("heading", { name: "Visit with Dr. Patel" })).toBeVisible();
    const lists = (name: string) => within(screen.getByRole("region", { name })).getAllByRole("listitem").map((li) => li.textContent);
    expect(lists("My questions")).toEqual(sheet.questions);
    expect(lists("My medications")).toEqual(["baclofen 10 mg"]);
    expect(lists("What changed")).toEqual(sheet.changes);
  });

  it("says no medications in your notes only when none were offered", () => {
    const offered = [{ text: "baclofen 10 mg", source: "notes" as const, part: "medications" as const }];
    render(<PrepSheet sheet={{ questions: [], medications: [], changes: [], offered }} />);
    expect(screen.queryByText("No medications in your notes.")).toBeNull();
    expect(screen.getByText("Tick a medicine below to add it.")).toBeVisible();
  });

  it("says plainly when a part is empty", () => {
    render(<PrepSheet sheet={{ questions: [], medications: [], changes: [] }} />);
    expect(screen.getByText("No questions yet.")).toBeVisible();
    expect(screen.getByText("No medications in your notes.")).toBeVisible();
    expect(screen.getByText("Nothing new since the last visit.")).toBeVisible();
  });

  it("says which medications were left off because the notes do not name them", () => {
    render(<PrepSheet sheet={{ ...sheet, notInNotes: ["warfarin 5 mg"] }} />);
    expect(screen.getByText("Left off because your notes don't name them: warfarin 5 mg.")).toBeVisible();
    expect(within(screen.getByRole("region", { name: "My medications" })).queryByText("warfarin 5 mg")).toBeNull();
  });

  it("offers Print and Share only when the host can do them, as buttons of at least 48 px", async () => {
    const onPrint = vi.fn();
    const onShare = vi.fn();
    const { rerender } = render(<PrepSheet sheet={sheet} />);
    expect(screen.queryByRole("button", { name: "Print" })).toBeNull();
    rerender(<PrepSheet sheet={sheet} onPrint={onPrint} onShare={onShare} />);
    await userEvent.click(screen.getByRole("button", { name: "Print" }));
    await userEvent.click(screen.getByRole("button", { name: "Share" }));
    expect(onPrint).toHaveBeenCalledTimes(1);
    expect(onShare).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Print" })).toHaveClass("min-h-12");
  });
});

describe("prepSheetText", () => {
  it("is plain text to print, text or share", () => {
    expect(prepSheetText(sheet, "Visit with Dr. Patel")).toBe(
      [
        "Visit with Dr. Patel",
        "",
        "My questions",
        "- Can I walk further?",
        "- Is swallowing harder at dinner normal?",
        "",
        "My medications",
        "- baclofen 10 mg",
        "",
        "What changed",
        "- Swallowing is harder at dinner.",
      ].join(String.fromCharCode(10)),
    );
  });

  it("leaves out a part with nothing in it, and never prints the left-off medications", () => {
    const text = prepSheetText({ questions: ["Why?"], medications: [], changes: [], notInNotes: ["warfarin"] });
    expect(text).toContain("My questions");
    expect(text).not.toContain("My medications");
    expect(text).not.toContain("warfarin");
  });
});

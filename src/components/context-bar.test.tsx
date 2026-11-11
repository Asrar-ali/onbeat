import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ContextButton, ContextChips, OffTheRecordStrip } from "./context-bar";

const props = (over: Partial<Parameters<typeof ContextChips>[0]> = {}) => ({
  places: [],
  people: [],
  offTheRecord: false,
  onChange: vi.fn(),
  onOffTheRecord: vi.fn(),
  ...over,
});

describe("ContextChips with a long name", () => {
  const note = (id: string, name: string) => ({ id, kind: "person", text: name + ": my key worker", entities: [name] }) as never;

  it("keeps the chip its room and lets the chips wrap, so the name is not shrunk until it is cut", () => {
    const { container } = render(<ContextChips {...props({ people: [note("p1", "Riverside Community Rehab Centre")], partnerId: "p1" })} />);
    const chip = screen.getByTitle("Talking with: Riverside Community Rehab Centre");
    expect(chip).toHaveClass("shrink-0");
    expect(container.firstElementChild).toHaveClass("flex-wrap");
  });

  it("does not count the words shown when nothing is chosen as a long name", () => {
    const { container } = render(<ContextChips {...props()} />);
    expect(screen.getByTitle("Talking with: Who are you with?")).toHaveClass("min-w-0");
    expect(container.firstElementChild).not.toHaveClass("flex-wrap");
  });

  it("lets a short name shrink with the bar, as before", () => {
    const { container } = render(<ContextChips {...props({ people: [note("p1", "Sam")], partnerId: "p1" })} />);
    expect(screen.getByTitle("Talking with: Sam")).toHaveClass("min-w-0");
    expect(container.firstElementChild).not.toHaveClass("flex-wrap");
  });
});

describe("ContextChips", () => {
  it("has an Off the record switch that says whether it is on", async () => {
    const onOffTheRecord = vi.fn();
    const { rerender } = render(<ContextChips {...props({ onOffTheRecord })} />);
    const toggle = screen.getByRole("button", { name: "Off the record" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(toggle).toHaveAccessibleDescription(/Nothing from this conversation is queued for suggested notes/);
    await userEvent.click(toggle);
    expect(onOffTheRecord).toHaveBeenCalledWith(true);
    rerender(<ContextChips {...props({ onOffTheRecord, offTheRecord: true })} />);
    expect(screen.getByRole("button", { name: "Off the record" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Off the record" }));
    expect(onOffTheRecord).toHaveBeenLastCalledWith(false);
  });

  it("is a 48 px button that says what it is in words, named and described for everyone", () => {
    render(<ContextChips {...props()} />);
    const toggle = screen.getByRole("button", { name: "Off the record" });
    expect(toggle).toHaveClass("min-h-12");
    expect(toggle).toHaveAttribute("title", "Off the record");
    expect(toggle).toHaveTextContent("Off the record");
  });
});

describe("OffTheRecordStrip", () => {
  it("says in words what off the record means", () => {
    render(<OffTheRecordStrip />);
    expect(screen.getByText("Off the record. No notes are suggested and captions stay on this device.")).toBeVisible();
  });
});

describe("ContextButton", () => {
  it("shows in words, under the chip, that the conversation is off the record", () => {
    const { rerender } = render(<ContextButton {...props()} />);
    expect(screen.queryByText(/Off the record\./)).toBeNull();
    rerender(<ContextButton {...props({ offTheRecord: true })} />);
    expect(screen.getByText("Off the record. No notes are suggested and captions stay on this device.")).toBeVisible();
    expect(screen.getByRole("button", { name: /^Where and who/ })).toHaveAccessibleName(/off the record/);
  });

  it("turns it on from the Where and who sheet", async () => {
    const onOffTheRecord = vi.fn();
    render(<ContextButton {...props({ onOffTheRecord })} />);
    await userEvent.click(screen.getByRole("button", { name: /^Where and who/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Where and who" }));
    const box = sheet.getByRole("checkbox", { name: "Off the record" });
    expect(box).not.toBeChecked();
    expect(box).toHaveAccessibleDescription(/Nothing from this conversation is queued for suggested notes/);
    await userEvent.click(box);
    expect(onOffTheRecord).toHaveBeenCalledWith(true);
  });
});

describe("long names are never cut (UX-21)", () => {
  const long = "Riverside Community Rehabilitation Centre, East Wing";
  const note = (id: string, name: string) => ({ id, kind: "place", text: name, entities: [name] }) as never;
  const longProps = () => props({ places: [note("pl1", long)], people: [note("pe1", "Dr Alexandra Konstantinopoulos-Smythe")], placeId: "pl1", partnerId: "pe1" });

  it("wide bar: the chip shows the whole name, wrapping to at most two lines, with the full name in its title and in the select", () => {
    render(<ContextChips {...longProps()} />);
    const text = screen.getAllByText(long, { selector: "[data-chip-name]" });
    expect(text).toHaveLength(1);
    expect(text[0].className).toContain("line-clamp-2");
    expect(text[0].className).not.toContain("truncate");
    expect(text[0].closest("label")).toHaveAttribute("title", `Place: ${long}`);
    expect(screen.getByText("Dr Alexandra Konstantinopoulos-Smythe", { selector: "[data-chip-name]" })).toBeInTheDocument();
    // The real select is still there to be tapped, keyed or scanned.
    expect(screen.getByRole("combobox", { name: "Place" })).toHaveValue("pl1");
  });

  it("says Add a place when none is picked", () => {
    render(<ContextChips {...props()} />);
    expect(screen.getByText("Add a place", { selector: "[data-chip-name]" })).toBeInTheDocument();
    expect(screen.getByText("Who are you with?", { selector: "[data-chip-name]" })).toBeInTheDocument();
  });

  it("phone chip: each name wraps to at most two lines and is not truncated; the name has all of it", () => {
    render(<ContextButton {...longProps()} />);
    const button = screen.getByRole("button", { name: `Where and who: ${long}, Dr Alexandra Konstantinopoulos-Smythe` });
    for (const el of within(button).getAllByText(/Riverside|Konstantinopoulos/)) {
      expect(el.className).toContain("line-clamp-2");
      expect(el.className).not.toContain("truncate");
    }
  });
});

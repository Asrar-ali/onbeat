import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ContextButton, ContextChips } from "./context-bar";
import { PackPhrases, PackSelect } from "./pack-picker";

describe("PackSelect", () => {
  it("offers no situation and the five packs by name", () => {
    render(<PackSelect value={undefined} onChange={vi.fn()} className="x" />);
    const select = screen.getByRole("combobox", { name: "Situation" });
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["No situation", "Doctor", "Physio", "Pharmacy", "Front desk", "Café"]);
    expect(select).toHaveValue("");
  });

  it("reports the pack picked, and undefined for none", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<PackSelect value={undefined} onChange={onChange} className="x" />);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Situation" }), "pharmacy");
    expect(onChange).toHaveBeenLastCalledWith("pharmacy");
    rerender(<PackSelect value="pharmacy" onChange={onChange} className="x" />);
    expect(screen.getByRole("combobox", { name: "Situation" })).toHaveValue("pharmacy");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Situation" }), "");
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });
});

const props = (over: Partial<Parameters<typeof ContextChips>[0]> = {}) => ({
  places: [],
  people: [],
  offTheRecord: false,
  onChange: vi.fn(),
  onOffTheRecord: vi.fn(),
  onPack: vi.fn(),
  ...over,
});

describe("the picker in the context bar", () => {
  it("is a chip beside Place and Talking with on wide screens", async () => {
    const onPack = vi.fn();
    render(<ContextChips {...props({ onPack })} />);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Situation" }), "doctor");
    expect(onPack).toHaveBeenCalledWith("doctor");
  });

  it("is in the Where and who sheet on phones, and the chip says the situation", async () => {
    const onPack = vi.fn();
    const { rerender } = render(<ContextButton {...props({ onPack })} />);
    await userEvent.click(screen.getByRole("button", { name: /^Where and who/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Where and who" }));
    await userEvent.selectOptions(sheet.getByRole("combobox", { name: "Situation" }), "cafe");
    expect(onPack).toHaveBeenCalledWith("cafe");
    rerender(<ContextButton {...props({ onPack, packId: "cafe" })} />);
    expect(screen.getAllByRole("button", { name: /^Where and who: Add a place, Who are you with\?, Café/ }).length).toBeGreaterThan(0);
  });

  it("leaves the bar as it was when no picker is wired", () => {
    render(<ContextChips {...props({ onPack: undefined })} />);
    expect(screen.queryByRole("combobox", { name: "Situation" })).toBeNull();
  });
});

describe("PackPhrases", () => {
  it("shows the pack's phrases under its name, one tap to say each", async () => {
    const onSpeak = vi.fn();
    render(<PackPhrases packId="pharmacy" onSpeak={onSpeak} />);
    expect(screen.getByRole("group", { name: "Phrases for Pharmacy" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Is it ready?" }));
    expect(onSpeak).toHaveBeenCalledWith("Is it ready?");
    expect(screen.getAllByRole("button")).toHaveLength(5);
  });

  it("shows nothing without a pack", () => {
    const { container } = render(<PackPhrases packId={undefined} onSpeak={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});

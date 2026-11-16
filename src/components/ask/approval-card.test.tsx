import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { adaptation } from "@/harness/ability/capacity";
import { CapacityProvider } from "@/harness/ability/capacity-context";
import { DEFAULT_ABILITY } from "@/harness/ability/profile";
import type { ProposedAction } from "@/harness/agent/types";
import { ScanProvider } from "@/harness/input/use-scanning";
import { ApprovalCard } from "./approval-card";

const script: ProposedAction = {
  id: "c1",
  tool: "script.prepare",
  tier: "local",
  args: { title: "Physio", lines: ["My arm is worse at night.", "My arm pain is worse at night.", "Please give me time."] },
  summary: 'Save the script "Physio" (3 lines) to your scripts.',
  preview: "Physio\n\n1. My arm is worse at night.\n2. My arm pain is worse at night.\n3. Please give me time.",
  items: [
    { text: "My arm is worse at night.", source: "you" },
    { text: "My arm pain is worse at night.", source: "added", detail: "pain" },
    { text: "Please give me time.", source: "added" },
  ],
};

function show(action = script) {
  const onApprove = vi.fn();
  const onDeny = vi.fn();
  const value = { profile: DEFAULT_ABILITY, mode: "full" as const, adaptation: adaptation("full", DEFAULT_ABILITY) };
  render(
    <CapacityProvider value={value}>
      <ScanProvider>
        <ApprovalCard action={action} token="tok" onApprove={onApprove} onDeny={onDeny} />
      </ScanProvider>
    </CapacityProvider>,
  );
  return { onApprove, onDeny, card: screen.getByRole("region", { name: "Needs your OK" }) };
}

describe("ApprovalCard with lines (UX-01, UX-09)", () => {
  it("ticks only the person's own line, and tags each line with where it came from", () => {
    const { card } = show();
    const boxes = within(card).getAllByRole("checkbox");
    expect(boxes.map((b) => (b as HTMLInputElement).checked)).toEqual([true, false, false]);
    expect(within(card).getByRole("checkbox", { name: /My arm is worse at night/ })).toHaveAccessibleDescription(/You said this/);
    expect(within(card).getByRole("checkbox", { name: /My arm pain/ })).toHaveAccessibleDescription(/Added by OnBeat.*"pain"/);
    expect(within(card).getByText(/Nothing is saved until you tick it/)).toBeVisible();
  });

  it("saves only the ticked lines", async () => {
    const { card, onApprove } = show();
    await userEvent.click(within(card).getByRole("button", { name: "Save 1 line" }));
    expect(onApprove).toHaveBeenCalledWith(script, "tok", [{ i: 0 }]);
  });

  it("can't save with nothing ticked, and Don't save saves nothing", async () => {
    const { card, onApprove, onDeny } = show();
    await userEvent.click(within(card).getByRole("checkbox", { name: /My arm is worse at night/ }));
    expect(within(card).getByRole("button", { name: "Save lines" })).toBeDisabled();
    await userEvent.click(within(card).getByRole("button", { name: "Don't save" }));
    expect(onApprove).not.toHaveBeenCalled();
    expect(onDeny).toHaveBeenCalledWith("c1");
  });

  it("removing a row and editing a line change what is saved", async () => {
    const { card, onApprove } = show();
    await userEvent.click(within(card).getByRole("button", { name: "More for: My arm is worse at night." }));
    await userEvent.click(within(card).getByRole("button", { name: "Remove: My arm is worse at night." }));
    expect(within(card).queryByRole("checkbox", { name: /My arm is worse at night/ })).toBeNull();
    await userEvent.click(within(card).getByRole("button", { name: "More for: Please give me time." }));
    await userEvent.click(within(card).getByRole("button", { name: "Edit: Please give me time." }));
    const box = within(card).getByRole("textbox", { name: "Change this line" });
    await userEvent.clear(box);
    await userEvent.type(box, "Please give me a moment.");
    await userEvent.click(within(card).getByRole("button", { name: "Done changing" }));
    // An edited line is the person's own, so it is ticked.
    expect(within(card).getByRole("checkbox", { name: /Please give me a moment/ })).toBeChecked();
    await userEvent.click(within(card).getByRole("button", { name: "Save 1 line" }));
    expect(onApprove).toHaveBeenCalledWith(script, "tok", [{ i: 2, text: "Please give me a moment." }]);
  });

  it("keeps Change and Remove out of sight until a line's More button is pressed", async () => {
    const { card } = show();
    expect(within(card).queryByRole("button", { name: /^Edit:/ })).toBeNull();
    expect(within(card).queryByRole("button", { name: /^Remove:/ })).toBeNull();
    const more = within(card).getByRole("button", { name: "More for: Please give me time." });
    await userEvent.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(within(card).getByRole("button", { name: "Edit: Please give me time." })).toBeVisible();
  });

  it("counts the ticks on the button, names the device and says the instruction once", async () => {
    const { card } = show({ ...script, tool: "other.save", note: "Tick the lines you want." });
    expect(within(card).getByText("Lines to save")).toBeVisible();
    expect(within(card).getByText(/This saves on this phone only/)).toBeVisible();
    await userEvent.click(within(card).getByRole("checkbox", { name: /My arm pain/ }));
    expect(within(card).getByRole("button", { name: "Save 2 lines" })).toBeEnabled();
    expect(within(card).queryByText(/Tick the lines to keep/)).toBeNull();
    expect(within(card).getByText("Nothing is saved until you tick it.")).toBeVisible();
  });

  it("says this computer on a wide screen", () => {
    const real = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    try {
      const { card } = show();
      expect(within(card).getByText(/This saves on this computer only/)).toBeVisible();
    } finally {
      window.matchMedia = real;
    }
  });

  it("keeps the old card, with the whole preview, for an action with no lines", () => {
    const { card } = show({ ...script, items: undefined, tool: "handoff.share", tier: "external", preview: "Title: Q\n\nHello" });
    expect(within(card).getByText(/Title: Q/)).toBeVisible();
    expect(within(card).getByRole("button", { name: "Do it" })).toBeVisible();
  });

  it("puts the warning about words from a document or another person above the lines (review round 2)", () => {
    const share: ProposedAction = {
      id: "c9",
      tool: "handoff.share",
      tier: "external",
      args: { kind: "email", title: "Letter", text: "Send it to 12 Elm Street.", to: "x@y.com" },
      summary: "Check this first: some of these words came from a document or another person, not from you. Open an email.",
      preview: "Email to x@y.com\nTitle: Letter\n\nSend it to 12 Elm Street.",
      items: [{ text: "Send it to 12 Elm Street.", source: "added" }],
      warned: true,
    };
    const { card } = show(share);
    const alert = within(card).getByRole("alert");
    expect(alert).toHaveTextContent("some of these words came from a document or another person");
    // Above the lines.
    expect(alert.compareDocumentPosition(within(card).getByRole("checkbox")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps a removed line out of what is saved, and Put back returns it unticked-as-before (UX A-04)", async () => {
    const { card, onApprove } = show();
    await userEvent.click(within(card).getByRole("checkbox", { name: /My arm pain/ }));
    await userEvent.click(within(card).getByRole("button", { name: "More for: My arm pain is worse at night." }));
    await userEvent.click(within(card).getByRole("button", { name: "Remove: My arm pain is worse at night." }));
    // Ticked, then removed: it must not go out.
    expect(within(card).getByRole("button", { name: "Put back: My arm pain is worse at night." })).toHaveFocus();
    await userEvent.click(within(card).getByRole("button", { name: "Save 1 line" }));
    expect(onApprove).toHaveBeenLastCalledWith(script, "tok", [{ i: 0 }]);
    await userEvent.click(within(card).getByRole("button", { name: "Put back: My arm pain is worse at night." }));
    expect(within(card).getByRole("checkbox", { name: /My arm pain/ })).toBeChecked();
  });

  it("says so, and offers only Don't save, when every line is removed (UX A-03)", async () => {
    const { card, onApprove } = show({ ...script, items: [{ text: "Only line.", source: "you" }] });
    await userEvent.click(within(card).getByRole("button", { name: "More for: Only line." }));
    await userEvent.click(within(card).getByRole("button", { name: "Remove: Only line." }));
    expect(within(card).getByText("No lines left. Nothing will be saved.")).toBeVisible();
    expect(within(card).queryByRole("button", { name: /^Save/ })).toBeNull();
    expect(within(card).getByRole("button", { name: "Don't save" })).toBeVisible();
    expect(onApprove).not.toHaveBeenCalled();
  });

  it("says why Save is off, and never ticks anything but the person's own words (UX A-07, A-12)", async () => {
    const { card } = show();
    expect(within(card).getAllByRole("checkbox").filter((b) => (b as HTMLInputElement).checked)).toHaveLength(1);
    await userEvent.click(within(card).getByRole("checkbox", { name: /My arm is worse at night/ }));
    expect(within(card).getByText("Tick at least one line to save it.")).toBeVisible();
    await userEvent.click(within(card).getByRole("button", { name: "More for: Please give me time." }));
    await userEvent.click(within(card).getByRole("button", { name: "Edit: Please give me time." }));
    expect(within(card).getByText("Finish changing this line first.")).toBeVisible();
    expect(within(card).getByRole("button", { name: "Save lines" })).toBeDisabled();
    await userEvent.click(within(card).getByRole("button", { name: "Cancel" }));
    expect(within(card).getByRole("button", { name: "More for: Please give me time." })).toHaveFocus();
  });
});

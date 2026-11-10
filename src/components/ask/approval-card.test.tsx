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
    await userEvent.click(within(card).getByRole("button", { name: "Save on this phone" }));
    expect(onApprove).toHaveBeenCalledWith(script, "tok", [{ i: 0 }]);
  });

  it("can't save with nothing ticked, and Don't save saves nothing", async () => {
    const { card, onApprove, onDeny } = show();
    await userEvent.click(within(card).getByRole("checkbox", { name: /My arm is worse at night/ }));
    expect(within(card).getByRole("button", { name: "Save on this phone" })).toBeDisabled();
    await userEvent.click(within(card).getByRole("button", { name: "Don't save" }));
    expect(onApprove).not.toHaveBeenCalled();
    expect(onDeny).toHaveBeenCalledWith("c1");
  });

  it("removing a row and editing a line change what is saved", async () => {
    const { card, onApprove } = show();
    await userEvent.click(within(card).getByRole("button", { name: "Remove: My arm is worse at night." }));
    expect(within(card).queryByRole("checkbox", { name: /My arm is worse at night/ })).toBeNull();
    await userEvent.click(within(card).getByRole("button", { name: "Edit: Please give me time." }));
    const box = within(card).getByRole("textbox", { name: "Change this line" });
    await userEvent.clear(box);
    await userEvent.type(box, "Please give me a moment.");
    await userEvent.click(within(card).getByRole("button", { name: "Done changing" }));
    // An edited line is the person's own, so it is ticked.
    expect(within(card).getByRole("checkbox", { name: /Please give me a moment/ })).toBeChecked();
    await userEvent.click(within(card).getByRole("button", { name: "Save on this phone" }));
    expect(onApprove).toHaveBeenCalledWith(script, "tok", [{ i: 2, text: "Please give me a moment." }]);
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
});

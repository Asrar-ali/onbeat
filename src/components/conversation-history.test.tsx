import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import type { Turn } from "@/lib/types";
import { ConversationHistory, EARLIER_LABEL } from "./conversation-history";

const turns: Turn[] = [
  { id: "1", speaker: "partner", text: "What size?", at: 1000 },
  { id: "2", speaker: "user", text: "Large, please.", at: 2000 },
  { id: "3", speaker: "partner", text: "Anything else?", at: 3000, via: "Typed on Sam's phone" },
];

function Harness({ list = turns }: { list?: Turn[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        {EARLIER_LABEL}
      </button>
      <ConversationHistory open={open} onClose={() => setOpen(false)} turns={list} partnerName="Dana" />
    </>
  );
}

describe("ConversationHistory", () => {
  it("lists every line, oldest first, with who said it, and closes", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: EARLIER_LABEL }));
    const dialog = screen.getByRole("dialog", { name: "Earlier lines" });
    const items = within(within(dialog).getByRole("list", { name: "Lines, oldest first" })).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent(/Dana.*What size?/);
    expect(items[1]).toHaveTextContent("You");
    expect(items[2]).toHaveTextContent("Typed on Sam's phone");
    expect(within(dialog).getByText("3 lines. The newest is last.")).toBeVisible();
    await userEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("list", { name: "Lines, oldest first" })).toBeNull();
    expect(screen.getByRole("button", { name: EARLIER_LABEL })).toHaveFocus();
  });

  it("says so when nothing has been said, and offers nothing to change", async () => {
    render(<Harness list={[]} />);
    await userEvent.click(screen.getByRole("button", { name: EARLIER_LABEL }));
    const dialog = screen.getByRole("dialog", { name: "Earlier lines" });
    expect(within(dialog).getByText("Nothing has been said yet.")).toBeVisible();
    expect(within(dialog).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Close"]);
  });
});

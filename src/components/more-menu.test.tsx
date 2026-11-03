import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { MoreMenu, type MenuAction } from "./more-menu";

const actions = (...fns: (() => void)[]): MenuAction[] => [
  { id: "read", label: "Read a letter or form", icon: <span />, onSelect: fns[0] ?? vi.fn() },
  { id: "share", label: "Share on their phone", icon: <span />, onSelect: fns[1] ?? vi.fn() },
];

describe("MoreMenu", () => {
  it("is one button, named More, until it is opened", async () => {
    render(<MoreMenu actions={actions()} />);
    const toggle = screen.getByRole("button", { name: "More" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Read a letter or form" })).toBeNull();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Read a letter or form" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Share on their phone" })).toBeVisible();
  });

  it("runs the entry that is picked, closes, and keeps focus on More", async () => {
    const onShare = vi.fn();
    render(<MoreMenu actions={actions(vi.fn(), onShare)} />);
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    await userEvent.click(screen.getByRole("button", { name: "Share on their phone" }));
    expect(onShare).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Share on their phone" })).toBeNull();
    expect(screen.getByRole("button", { name: "More" })).toHaveFocus();
  });

  it("closes on Escape and gives focus back to More", async () => {
    render(<MoreMenu actions={actions()} />);
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("button", { name: "Read a letter or form" })).toBeNull();
    expect(screen.getByRole("button", { name: "More" })).toHaveFocus();
  });

  it("closes when you press elsewhere", async () => {
    render(
      <div>
        <button type="button">Elsewhere</button>
        <MoreMenu actions={actions()} />
      </div>,
    );
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    await userEvent.click(screen.getByRole("button", { name: "Elsewhere" }));
    expect(screen.queryByRole("button", { name: "Read a letter or form" })).toBeNull();
  });

  it("says what is going on behind it in its name, so a sharing room is never hidden", () => {
    render(<MoreMenu actions={actions()} note="sharing on their phone" />);
    expect(screen.getByRole("button", { name: "More, sharing on their phone" })).toBeInTheDocument();
  });

  it("is not there with nothing to offer", () => {
    const { container } = render(<MoreMenu actions={[]} />);
    expect(within(container).queryByRole("button")).toBeNull();
  });
});

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Reply } from "@/lib/types";
import { ReplyList } from "./reply-list";

const replies: Reply[] = [
  { text: "Large, please.", noteIds: [], source: "model" },
  { text: "Medium, please.", noteIds: [], source: "model" },
  { text: "Small, please.", noteIds: [], source: "model" },
];

describe("ReplyList prefetch", () => {
  it("hover on reply 2 asks for its clip ahead of time", async () => {
    const onPrefetch = vi.fn();
    render(<ReplyList replies={replies} speaking={null} status="ready" onSpeak={vi.fn()} onStop={vi.fn()} onPrefetch={onPrefetch} />);
    await userEvent.hover(screen.getByRole("button", { name: "Medium, please." }));
    expect(onPrefetch).toHaveBeenCalledWith("Medium, please.");
  });

  it("keyboard focus on reply 2 asks for its clip ahead of time", async () => {
    const onPrefetch = vi.fn();
    render(<ReplyList replies={replies} speaking={null} status="ready" onSpeak={vi.fn()} onStop={vi.fn()} onPrefetch={onPrefetch} />);
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Medium, please." })).toHaveFocus();
    expect(onPrefetch).toHaveBeenLastCalledWith("Medium, please.");
  });

  it("touching a reply does it too, since the pointer arrives just before the tap", async () => {
    const onPrefetch = vi.fn();
    render(<ReplyList replies={replies} speaking={null} status="ready" onSpeak={vi.fn()} onStop={vi.fn()} onPrefetch={onPrefetch} />);
    await userEvent.pointer({ target: screen.getByRole("button", { name: "Small, please." }), keys: "[TouchA]" });
    expect(onPrefetch).toHaveBeenCalledWith("Small, please.");
  });

  it("works without a prefetch handler", async () => {
    render(<ReplyList replies={replies} speaking={null} status="ready" onSpeak={vi.fn()} onStop={vi.fn()} />);
    await userEvent.hover(screen.getByRole("button", { name: "Medium, please." }));
    await userEvent.tab();
  });
});

describe("ReplyList capacity sizes", () => {
  it("keeps the usual size by default", () => {
    render(<ReplyList replies={replies} speaking={null} status="ready" onSpeak={vi.fn()} onStop={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Large, please." })).not.toHaveAttribute("style");
  });

  it("makes each reply as tall as the target plus its padding, and keeps room for the options shown", () => {
    const { container } = render(<ReplyList replies={replies.slice(0, 1)} slots={2} targetPx={72} speaking={null} status="ready" onSpeak={vi.fn()} onStop={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Large, please." })).toHaveStyle({ minHeight: "92px" });
    // One reply and one empty place, both the same height.
    const items = container.querySelectorAll("ol > li");
    expect(items).toHaveLength(2);
    expect(items[1]).toHaveStyle({ minHeight: "92px" });
  });

  it("reserves room for the options shown before any reply comes", () => {
    const { container } = render(<ReplyList replies={[]} reserve slots={2} targetPx={72} speaking={null} status="idle" onSpeak={vi.fn()} onStop={vi.fn()} />);
    // Two 92 px rows and the 12 px gap between them.
    expect(container.querySelector("div.text-muted")).toHaveStyle({ minHeight: "196px" });
  });
});

describe("ReplyList stale replies (UX-05)", () => {
  it("keeps them in place but cannot be chosen, and says it is thinking", async () => {
    const onSpeak = vi.fn();
    const { container } = render(<ReplyList replies={replies} stale speaking={null} status="thinking" onSpeak={onSpeak} onStop={vi.fn()} />);
    const first = screen.getByRole("button", { name: "Large, please." });
    expect(first).toBeDisabled();
    expect(first).toHaveAttribute("aria-disabled", "true");
    expect(container.querySelectorAll("ol > li")).toHaveLength(3);
    expect(container.querySelector("ol")).toHaveAttribute("aria-busy", "true");
    await userEvent.click(first);
    expect(onSpeak).not.toHaveBeenCalled();
    expect(screen.getAllByText("Thinking about replies…").length).toBeGreaterThan(0);
    expect(screen.queryByText("Replies ready")).toBeNull();
  });

  it("is chosen as usual once they are current", async () => {
    const onSpeak = vi.fn();
    render(<ReplyList replies={replies} speaking={null} status="ready" onSpeak={onSpeak} onStop={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Large, please." }));
    expect(onSpeak).toHaveBeenCalledWith("Large, please.", { reply: expect.objectContaining({ text: "Large, please." }) });
  });
});

describe("ReplyList stale details (fix round 1)", () => {
  it("keeps keyboard focus on the list when the focused reply goes stale, and drops the number shortcuts", async () => {
    const { rerender } = render(<ReplyList replies={replies} speaking={null} status="ready" onSpeak={vi.fn()} onStop={vi.fn()} />);
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: "Medium, please." })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Medium, please." })).toHaveAttribute("aria-keyshortcuts", "2");
    rerender(<ReplyList replies={replies} stale speaking={null} status="thinking" onSpeak={vi.fn()} onStop={vi.fn()} />);
    expect(document.getElementById("replies")).toHaveFocus();
    expect(screen.getByRole("button", { name: "Medium, please." })).not.toHaveAttribute("aria-keyshortcuts");
  });

  it("labels replies worded from the notes", () => {
    render(<ReplyList replies={[{ text: "My date of birth is March 2nd, 1960.", noteIds: ["n"], source: "notes" }]} speaking={null} status="ready" onSpeak={vi.fn()} onStop={vi.fn()} />);
    expect(screen.getByText("From your notes")).toBeInTheDocument();
  });
});

describe("ReplyList thinking", () => {
  it("shows three still rows and one plain line while replies are on their way, not the instruction", () => {
    const { container } = render(<ReplyList replies={[]} reserve speaking={null} status="thinking" onSpeak={vi.fn()} onStop={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent("Thinking of replies…");
    expect(screen.queryByText(/Replies show up here/)).toBeNull();
    expect(container.querySelectorAll("[data-thinking] li")).toHaveLength(3);
  });

  it("says the instruction, and where notes live, only when nothing is on its way", () => {
    render(<ReplyList replies={[]} speaking={null} status="idle" onSpeak={vi.fn()} onStop={vi.fn()} />);
    expect(screen.queryByText(/Replies show up here/)).toBeNull();
    expect(screen.getByText(/any time from the profile menu/)).toBeInTheDocument();
  });
});

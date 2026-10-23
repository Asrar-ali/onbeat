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

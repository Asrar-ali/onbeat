import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appendLedgerEvent } from "@/harness/ledger/events";
import { appendLedger, hashText, setKeepMyWords } from "@/harness/ledger/ledger";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { SessionSummaryView, PRINTING_SUMMARY_CLASS } from "./session-summary";

afterEach(() => vi.restoreAllMocks());

const T0 = 1_800_000_000_000;

async function seed() {
  const kv = memoryKeyValue();
  await setKeepMyWords("p1", true, kv);
  await appendLedger("p1", { at: T0, kind: "spoken", how: "picked", aiDrafted: true, textHash: await hashText("secret words"), text: "secret words", replyMs: 4000 }, kv);
  await appendLedger("p1", { at: T0 + 120_000, kind: "spoken", how: "typed", aiDrafted: false, textHash: await hashText("more private"), text: "more private" }, kv);
  await appendLedgerEvent("p1", { at: T0 + 60_000, event: "stopped" }, kv);
  return kv;
}

describe("SessionSummaryView", () => {
  it("shows plain-language numbers and never the words, even with keep-my-words on", async () => {
    render(<SessionSummaryView profileId="p1" kv={await seed()} onDone={vi.fn()} />);
    expect(await screen.findByText("Lines spoken")).toBeVisible();
    expect(screen.getByText("Length of session").nextSibling).toHaveTextContent("2 minutes");
    expect(screen.getByText("Times Stop was pressed").nextSibling).toHaveTextContent("1");
    expect(screen.getByText(/Median time from when their speech was heard/).nextSibling).toHaveTextContent("4.0 seconds");
    expect(document.body.textContent).not.toMatch(/secret words|more private/);
  });

  it("says quick phrases, and has no screen-setting row", async () => {
    render(<SessionSummaryView profileId="p1" kv={await seed()} onDone={vi.fn()} />);
    expect(await screen.findByText("Quick phrases")).toBeVisible();
    expect(screen.queryByText(/Screen setting/)).toBeNull();
    expect(screen.queryByText(/Floor lines/)).toBeNull();
  });

  it("prints and downloads a CSV", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const announce = vi.fn();
    render(<SessionSummaryView profileId="p1" kv={await seed()} onDone={vi.fn()} announce={announce} />);
    await userEvent.click(await screen.findByRole("button", { name: "Print or save as PDF" }));
    expect(print).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(announce).toHaveBeenCalledWith("Saved the sessions as a spreadsheet file.");
    expect(document.documentElement.classList.contains(PRINTING_SUMMARY_CLASS)).toBe(true);
  });

  it("says so when there are no sessions", async () => {
    render(<SessionSummaryView profileId="p1" kv={memoryKeyValue()} onDone={vi.fn()} />);
    expect(await screen.findByText(/No sessions yet/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Download CSV" })).toBeNull();
  });
});

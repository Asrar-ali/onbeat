import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appendLedger, hashText, keepMyWords, setKeepMyWords } from "@/harness/ledger/ledger";
import { memoryKeyValue } from "@/lib/profiles/kv";
import { ago, LedgerView } from "./ledger-view";

afterEach(() => vi.restoreAllMocks());

async function seed() {
  const kv = memoryKeyValue();
  await setKeepMyWords("p1", true, kv);
  await appendLedger("p1", { at: 1_800_000_000_000, kind: "spoken", how: "typed", aiDrafted: false, textHash: await hashText("Hello."), text: "Hello." }, kv);
  await appendLedger("p1", { at: 1_800_000_100_000, kind: "action", how: "agent-approved", aiDrafted: true, tool: "handoff.share", textHash: await hashText("Share it"), text: "Share it" }, kv);
  return kv;
}

describe("LedgerView", () => {
  it("lists what was said and approved, newest first, with how and whether OnBeat drafted it", async () => {
    const kv = await seed();
    render(<LedgerView profileId="p1" kv={kv} onDone={vi.fn()} now={1_800_000_100_000 + 120_000} />);
    const items = await screen.findAllByRole("listitem");
    expect(items).toHaveLength(2);
    // Numbered, with a relative time, so rows differ with the words off.
    expect(items[0]).toHaveTextContent("2 of 2.");
    expect(items[0]).toHaveTextContent("2 min ago");
    expect(items[1]).toHaveTextContent("1 of 2.");
    expect(items[1]).toHaveTextContent("3 min ago");
    expect(items[0]).toHaveTextContent("You approved: handoff.share");
    expect(items[0]).toHaveTextContent("OnBeat drafted it and you said yes");
    expect(items[0]).toHaveTextContent("OnBeat drafted the words.");
    expect(items[0]).toHaveTextContent("Share it");
    expect(items[1]).toHaveTextContent("Typed");
    expect(items[1]).toHaveTextContent("You wrote the words.");
  });

  it("names how each line was made in plain words, with no mention of a code", async () => {
    const kv = memoryKeyValue();
    for (const how of ["picked", "typed", "quick"] as const) await appendLedger("p1", { at: 1_800_000_000_000, kind: "spoken", how, aiDrafted: false, textHash: await hashText(how) }, kv);
    render(<LedgerView profileId="p1" kv={kv} onDone={vi.fn()} now={1_800_000_000_000} />);
    const items = await screen.findAllByRole("listitem");
    expect(items.map((li) => li.textContent?.split("just now")[0])).toEqual(["3 of 3. Floor line", "2 of 3. Typed", "1 of 3. Said with a reply"]);
    expect(document.body.textContent).not.toMatch(/code/i);
    expect(screen.getByText(/Earlier lines stay without words/)).toBeVisible();
  });

  it("says how long ago in words", () => {
    const now = 10_000_000_000;
    expect([0, 90_000, 3_600_000, 7_200_000, 86_400_000, 3 * 86_400_000].map((d) => ago(now - d, now))).toEqual(["just now", "1 min ago", "1 hour ago", "2 hours ago", "1 day ago", "3 days ago"]);
  });

  it("says when there is nothing yet", async () => {
    render(<LedgerView profileId="p1" kv={memoryKeyValue()} onDone={vi.fn()} />);
    expect(await screen.findByText("Nothing here yet.")).toBeVisible();
  });

  it("exports the record as JSON", async () => {
    const kv = await seed();
    let blob: Blob | undefined;
    URL.createObjectURL = vi.fn((b: Blob) => ((blob = b), "blob:record"));
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const announce = vi.fn();
    render(<LedgerView profileId="p1" kv={kv} onDone={vi.fn()} announce={announce} />);
    await screen.findAllByRole("listitem");
    await userEvent.click(screen.getByRole("button", { name: "Export my record" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    const parsed = JSON.parse(await blob!.text()) as { v: number; profileId: string; entries: { how: string }[] };
    expect(blob!.type).toBe("application/json");
    expect(parsed).toMatchObject({ v: 1, profileId: "p1" });
    expect(parsed.entries.map((e) => e.how)).toEqual(["typed", "agent-approved"]);
    expect(announce).toHaveBeenCalledWith("Saved your record.");
  });

  it("turns keeping words on and off", async () => {
    const kv = memoryKeyValue();
    render(<LedgerView profileId="p1" kv={kv} onDone={vi.fn()} />);
    const box = await screen.findByRole("checkbox", { name: "Keep my words in the record" });
    expect(box).not.toBeChecked();
    await userEvent.click(box);
    await waitFor(async () => expect(await keepMyWords("p1", kv)).toBe(true));
    await userEvent.click(box);
    await waitFor(async () => expect(await keepMyWords("p1", kv)).toBe(false));
  });

  it("is done", async () => {
    const onDone = vi.fn();
    render(<LedgerView profileId="p1" kv={memoryKeyValue()} onDone={onDone} />);
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(onDone).toHaveBeenCalled();
  });
});

describe("LedgerView old rows", () => {
  it("prints the date once for a row older than a week", async () => {
    const kv = memoryKeyValue();
    await appendLedger("p1", { at: 1_800_000_000_000, kind: "spoken", how: "typed", aiDrafted: false, textHash: await hashText("x") }, kv);
    render(<LedgerView profileId="p1" kv={kv} onDone={vi.fn()} now={1_800_000_000_000 + 30 * 86_400_000} />);
    const text = (await screen.findAllByRole("listitem"))[0].textContent ?? "";
    const stamp = new Date(1_800_000_000_000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
    expect(text.split(stamp)).toHaveLength(2);
    expect(text).not.toContain("(");
  });
});

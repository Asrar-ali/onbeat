import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetSettings, setPictures } from "@/lib/settings";
import { FloorBar } from "./floor-bar";
import { PhraseRow } from "./phrase-row";
import { PicturesSetting } from "./pictures-setting";
import { ReplyList } from "./reply-list";

beforeEach(() => {
  localStorage.clear();
  forgetSettings();
});
afterEach(cleanup);

const replies = [{ text: "I need some water", source: "model" as const, noteIds: [] }, { text: "Thursday suits Maria", source: "model" as const, noteIds: [] }];
const list = (stale = false) => <ReplyList replies={replies} speaking={null} status="ready" stale={stale} onSpeak={vi.fn()} onStop={vi.fn()} />;
const pics = (c: HTMLElement) => [...c.querySelectorAll("[data-picture]")];

describe("pictures off (the default)", () => {
  it("shows no emoji anywhere", () => {
    const a = render(<FloorBar tone="polite" onSay={vi.fn()} />);
    expect(pics(a.container)).toHaveLength(0);
    const b = render(<PhraseRow phrases={[{ id: "1", text: "I am in pain" } as never]} onSpeak={vi.fn()} />);
    expect(pics(b.container)).toHaveLength(0);
    const c = render(list());
    expect(pics(c.container)).toHaveLength(0);
  });
});

describe("pictures on", () => {
  beforeEach(() => setPictures(true));
  it("leads a reply with one hidden picture, and the word is still the name", async () => {
    const { container } = render(list());
    await waitFor(() => expect(pics(container)).toHaveLength(1));
    const p = pics(container);
    expect(p[0].getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByRole("button", { name: /^I need some water/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^I need some water$/ }).textContent).toContain("I need some water");
  });
  it("shows none on replies that are out of date", () => {
    const { container } = render(list(true));
    expect(pics(container)).toHaveLength(0);
  });
  it("puts pictures on the hold line and phrases, always beside text", async () => {
    const a = render(<FloorBar tone="polite" onSay={vi.fn()} />);
    await waitFor(() => expect(pics(a.container).length).toBeGreaterThan(0));
    for (const el of pics(a.container)) expect((el.parentElement?.textContent ?? "").replace(el.textContent ?? "", "").trim().length).toBeGreaterThan(0);
    const b = render(<PhraseRow phrases={[{ id: "1", text: "I am in pain" } as never]} onSpeak={vi.fn()} />);
    await waitFor(() => expect(pics(b.container)).toHaveLength(1));
  });
});

describe("first load", () => {
  it("keeps the word map out of the first-load code: it is only imported on demand", () => {
    const src = readFileSync("src/lib/pictures/picture-cue.tsx", "utf8");
    expect(src).not.toMatch(/^import[^;]*from\s+["']\.\/pictures["']/m);
    expect(src).toMatch(/import\(["']\.\/pictures["']\)/);
    for (const f of ["floor-bar", "phrase-row", "reply-list", "keywords-composer", "pictures-setting"]) {
      expect(readFileSync(`src/components/${f}.tsx`, "utf8")).not.toMatch(/from\s+["']@\/lib\/pictures\/pictures["']/);
    }
  });
  it("draws nothing at all while the setting is off", () => {
    const { container } = render(list());
    expect(pics(container)).toHaveLength(0);
  });
});

describe("Show pictures control", () => {
  it("turns pictures on and off", () => {
    render(<PicturesSetting />);
    const box = screen.getByRole("checkbox", { name: "Show pictures" }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    expect(box.checked).toBe(false);
  });
});

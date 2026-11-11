import { afterEach, describe, expect, it, vi } from "vitest";
import { openHandoff } from "./handoff";

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "share");
  document.body.innerHTML = "";
});

describe("openHandoff", () => {
  it.each([
    ["sms", "sms:0412345678?body=Hi"],
    ["email", "mailto:a@b.com?subject=T&body=Hi"],
    ["call", "tel:0412345678"],
  ] as const)("opens a %s through its link", async (kind, href) => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    expect(await openHandoff({ kind, href, title: "T", text: "Hi" })).toBe("opened");
    expect(open).toHaveBeenCalledWith(href, "_self");
  });

  it("fails, and says so, for a link kind with no link", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    expect(await openHandoff({ kind: "sms", title: "T", text: "Hi" })).toBe("failed");
    expect(open).not.toHaveBeenCalled();
  });

  it.each(["javascript:alert(1)", " javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>1</script>", "https://evil.example/", "http://evil.example/", "vbscript:x", "file:///etc/passwd", "//evil.example", "sms", ""])(
    "never opens %j: only sms:, tel: and mailto: links are opened",
    async (href) => {
      const open = vi.spyOn(window, "open").mockReturnValue(null);
      for (const kind of ["sms", "email", "call"] as const) expect(await openHandoff({ kind, href, title: "T", text: "Hi" })).toBe("failed");
      expect(open).not.toHaveBeenCalled();
    },
  );

  it("opens those three schemes however they are capitalised", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    for (const href of ["SMS:0412345678", "Tel:0412345678", "MAILTO:a@b.com"]) expect(await openHandoff({ kind: "sms", href, title: "T", text: "Hi" })).toBe("opened");
    expect(open).toHaveBeenCalledTimes(3);
  });

  it("uses the share sheet when there is one; closing it is not a failure", async () => {
    const share = vi.fn().mockRejectedValue(new DOMException("closed", "AbortError"));
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    expect(await openHandoff({ kind: "share", title: "T", text: "Hi" })).toBe("shared");
    expect(share).toHaveBeenCalledWith({ title: "T", text: "Hi" });
  });

  it("copies the words when there is no share sheet", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    expect(await openHandoff({ kind: "share", title: "T", text: "Hi" })).toBe("copied");
    expect(writeText).toHaveBeenCalledWith("Hi");
  });

  it("saves a calendar file as a download", async () => {
    let blob: Blob | undefined;
    URL.createObjectURL = vi.fn((b: Blob) => ((blob = b), "blob:ics"));
    URL.revokeObjectURL = vi.fn();
    let name = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      name = this.download;
    });
    expect(await openHandoff({ kind: "ics", title: "Physio on Tuesday", text: "BEGIN:VCALENDAR\nEND:VCALENDAR" })).toBe("saved");
    expect(name).toBe("physio-on-tuesday.ics");
    expect(blob?.type).toBe("text/calendar");
    expect(await blob?.text()).toContain("BEGIN:VCALENDAR");
  });

  it("opens a print view with the title and words, escaped", async () => {
    expect(await openHandoff({ kind: "print", title: "Q <1>", text: "Can I walk <b>further</b>?" })).toBe("printing");
    const frame = document.querySelector("iframe")!;
    expect(frame.srcdoc).toContain("Q &lt;1&gt;");
    expect(frame.srcdoc).toContain("Can I walk &lt;b&gt;further&lt;/b&gt;?");
    expect(frame.srcdoc).not.toContain("<b>");
  });

  it("reports a failure instead of throwing", async () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    expect(await openHandoff({ kind: "share", title: "T", text: "Hi" })).toBe("failed");
  });
});

describe("a calendar file", () => {
  it("is saved as a download, and a data: link on the handoff is never navigated to", async () => {
    URL.createObjectURL = vi.fn(() => "blob:ics");
    URL.revokeObjectURL = vi.fn();
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(`${this.download}|${this.getAttribute("href")}`);
    });
    const result = await openHandoff({ kind: "ics", title: "Physio", text: "BEGIN:VCALENDAR", href: "data:text/calendar;charset=utf-8,BEGIN%3AVCALENDAR" });
    expect(result).toBe("saved");
    expect(open).not.toHaveBeenCalled();
    expect(clicked).toEqual(["physio.ics|blob:ics"]);
  });
});

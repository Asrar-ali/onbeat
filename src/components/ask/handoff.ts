import type { Handoff } from "@/harness/agent/types";

export type HandoffResult = "opened" | "shared" | "copied" | "saved" | "printing" | "failed";

/** What the person's own app is called, for the button that opens it again. */
export const HANDOFF_AGAIN: Record<Handoff["kind"], string> = {
  sms: "Open the text again",
  email: "Open the email again",
  call: "Call again",
  share: "Share again",
  ics: "Save the calendar file again",
  print: "Print again",
};

/** The button that opens it the first time, when it could not open by itself. */
export const HANDOFF_OPEN: Record<Handoff["kind"], string> = {
  sms: "Open the text",
  email: "Open the email",
  call: "Call now",
  share: "Share it",
  ics: "Save the calendar file",
  print: "Print it",
};

const SAFE_LINK = /^(?:sms|tel|mailto):/i;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "onbeat";

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function printView(h: Handoff): HandoffResult {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
  frame.srcdoc = `<!doctype html><meta charset="utf-8"><title>${escapeHtml(h.title)}</title><body style="font:20px/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem"><h1 style="font-size:28px">${escapeHtml(h.title)}</h1><p style="white-space:pre-wrap">${escapeHtml(h.text)}</p></body>`;
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 60_000);
  };
  document.body.appendChild(frame);
  return "printing";
}

function download(h: Handoff): HandoffResult {
  const url = URL.createObjectURL(new Blob([h.text], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug(h.title)}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "saved";
}

/**
 * Opens what the person approved in their own app: a text, email or call through its link, the
 * device's share sheet, a calendar file to save, or a print view. OnBeat sends nothing itself.
 * Where there is no share sheet, the words are copied so the person can paste them.
 */
export async function openHandoff(h: Handoff): Promise<HandoffResult> {
  try {
    switch (h.kind) {
      case "sms":
      case "email":
      case "call":
        // The server builds these from checked values; this is the second check. Anything else (javascript:, data:, a web page) is never opened.
        if (!h.href || !SAFE_LINK.test(h.href)) return "failed";
        window.open(h.href, "_self");
        return "opened";
      case "share":
        if (typeof navigator.share === "function") {
          try {
            await navigator.share({ title: h.title, text: h.text });
          } catch (err) {
            // Closing the share sheet is the person's choice, not a failure.
            if (!(err instanceof DOMException && err.name === "AbortError")) throw err;
          }
          return "shared";
        }
        await navigator.clipboard.writeText(h.text);
        return "copied";
      case "ics":
        return download(h);
      case "print":
        return printView(h);
    }
  } catch {
    return "failed";
  }
}

const SAID: Record<HandoffResult, string> = {
  opened: "Opened in your app. You press send.",
  shared: "Shared.",
  copied: "Copied. Paste it where you want it.",
  saved: "Saved to your downloads.",
  printing: "Opening the print view.",
  failed: "Couldn't open it. Use the button to try again.",
};

export const handoffSaid = (r: HandoffResult) => SAID[r];

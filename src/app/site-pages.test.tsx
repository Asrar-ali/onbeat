import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { leavesDeviceItems, yourVoiceHint } from "@/components/privacy-copy";
import { LAST_UPDATED_ISO } from "@/components/site-page";
import AboutPage from "./about/page";
import PrivacyPage from "./privacy/page";
import SafetyPage from "./safety/page";
import TermsPage from "./terms/page";

const pages = [
  ["about", AboutPage],
  ["privacy", PrivacyPage],
  ["terms", TermsPage],
  ["safety", SafetyPage],
] as const;

describe.each(pages)("/%s", (_name, Page) => {
  it("has one h1, the draft banner and a last-updated date", () => {
    render(<Page />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByText(/Draft\. Not yet checked by a lawyer/)).toBeInTheDocument();
    const updated = screen.getByText(/Last updated/);
    expect(updated.textContent).toMatch(/\d{4}/);
    expect(updated.querySelector("time")).toHaveAttribute("datetime", LAST_UPDATED_ISO);
  });

  afterEach(() => vi.unstubAllEnvs());

  it("hides the draft banner when NEXT_PUBLIC_LEGAL_REVIEWED is 1 or true, and keeps it otherwise", () => {
    for (const v of ["1", "true"]) {
      vi.stubEnv("NEXT_PUBLIC_LEGAL_REVIEWED", v);
      const { unmount } = render(<Page />);
      expect(screen.queryByText(/Draft\. Not yet checked by a lawyer/)).toBeNull();
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      unmount();
    }
    for (const v of ["", "0", "no"]) {
      vi.stubEnv("NEXT_PUBLIC_LEGAL_REVIEWED", v);
      const { unmount } = render(<Page />);
      expect(screen.getByText(/Draft\. Not yet checked by a lawyer/)).toBeInTheDocument();
      unmount();
    }
  });

  it("is one main landmark with the other pages linked from its footer, and no skipped heading levels", () => {
    const { container } = render(<Page />);
    expect(screen.getAllByRole("main")).toHaveLength(1);
    const footer = screen.getByRole("contentinfo");
    for (const [label, href] of [
      ["About", "/about"],
      ["Privacy", "/privacy"],
      ["Terms", "/terms"],
      ["Safety", "/safety"],
    ]) {
      expect(within(footer).getByRole("link", { name: label })).toHaveAttribute("href", href);
    }
    const levels = [...container.querySelectorAll("h1,h2,h3,h4")].map((h) => Number(h.tagName[1]));
    levels.forEach((level, i) => expect(level - (levels[i - 1] ?? 0)).toBeLessThanOrEqual(1));
  });

  it("claims no compliance with any law, and has no scripts, frames or images", () => {
    const { container } = render(<Page />);
    expect(container.textContent).not.toMatch(/compliant|complies with|certified|HIPAA|GDPR|PIPEDA|PHIPA|CCPA|COPPA/i);
    expect(container.querySelector("script, iframe, img")).toBeNull();
  });
});

describe("/privacy", () => {
  it("lists every row of What leaves this device, from privacy-copy", () => {
    render(<PrivacyPage />);
    const items = leavesDeviceItems("server");
    expect(screen.getAllByRole("term")).toHaveLength(items.length);
    for (const [feature, sentence] of items) {
      expect(screen.getByText(feature, { selector: "dt" })).toBeInTheDocument();
      expect(screen.getByText(sentence, { selector: "dd" })).toBeInTheDocument();
    }
    // The other ways to make your voice.
    expect(screen.getByText(yourVoiceHint("on-device-ai"))).toBeInTheDocument();
  });

  it("names ElevenLabs as the maker of OnBeat's voices only when the stand-in is on", () => {
    const { unmount } = render(<PrivacyPage />);
    expect(screen.queryByText(/has no voice service of its own/)).toBeNull();
    expect(screen.getByText(leavesDeviceItems("server").find(([f]) => f === "Your voice")![1], { selector: "dd" })).toBeInTheDocument();
    unmount();
    vi.stubEnv("ELEVENLABS_API_KEY", "test-key-not-real");
    vi.stubEnv("ELEVENLABS_STAND_IN", "1");
    try {
      render(<PrivacyPage />);
      expect(screen.getByText(leavesDeviceItems("server", true, "stand-in").find(([f]) => f === "Your voice")![1], { selector: "dd" })).toBeInTheDocument();
      expect(screen.getByText(/has no voice service of its own/)).toBeInTheDocument();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("covers the AI services, the voice service, the partner view relay, the cookie, export and delete, children and a contact", () => {
    const { container } = render(<PrivacyPage />);
    const text = container.textContent ?? "";
    expect(screen.getByRole("heading", { level: 2, name: /stays on this device/i })).toBeInTheDocument();
    expect(text).toMatch(/AI services?/);
    expect(text).toMatch(/the operator/i);
    expect(text).toMatch(/model running on the operator's own computer/i);
    expect(text).toMatch(/voice service/i);
    expect(text).toMatch(/Partner view/);
    expect(text).toMatch(/deleted when you stop sharing, or after 2 hours at most/i);
    expect(text).toMatch(/onbeat_s/);
    expect(text).toMatch(/limits/i);
    expect(text).toMatch(/never sent to analytics/i);
    expect(text).toMatch(/Export this profile/);
    expect(text).toMatch(/Delete this profile/);
    expect(text).toMatch(/not designed for children under 13/i);
    expect(text).not.toMatch(/\[.*contact.*\]/i);
  });
});

describe("/safety", () => {
  it("says it is not a medical device, AI can be wrong, the person approves, and the emergency button's limits", () => {
    const { container } = render(<SafetyPage />);
    const text = container.textContent ?? "";
    expect(text).toMatch(/not a medical device/i);
    expect(text).toMatch(/no diagnosis/i);
    expect(text).toMatch(/no medical advice/i);
    expect(text).toMatch(/AI can be wrong/i);
    expect(text).toMatch(/cannot catch everything/i);
    expect(text).toMatch(/You approve every action/i);
    expect(text).toMatch(/OnBeat sends nothing on your behalf/i);
    expect(text).toMatch(/does not call for you/i);
    expect(text).toMatch(/911, 999 or 112/);
    expect(text).toMatch(/not a replacement/i);
    expect(screen.getByRole("link", { name: /textwith911\.ca/ })).toHaveAttribute("href", "https://textwith911.ca");
  });
});

describe("/terms", () => {
  it("is a plain-language draft: free pilot, no warranty, acceptable use, operator contact", () => {
    const { container } = render(<TermsPage />);
    const text = container.textContent ?? "";
    expect(text).toMatch(/free pilot/i);
    expect(text).toMatch(/no warranty/i);
    expect(screen.getByRole("heading", { level: 2, name: /acceptable use/i })).toBeInTheDocument();
    expect(text).not.toMatch(/\[.*contact.*\]/i);
  });
});

describe("/about", () => {
  it("says what OnBeat is and who it is for, lists the abilities, has an Open OnBeat link to / and links the legal pages", () => {
    render(<AboutPage />);
    expect(screen.getByRole("link", { name: "Open OnBeat" })).toHaveAttribute("href", "/");
    for (const ability of ["Talk", "Words", "Partner view", "Ask OnBeat", "Read and fill", "Scripts", "Situation packs", "Emergency card"]) {
      expect(screen.getByRole("heading", { level: 3, name: ability })).toBeInTheDocument();
    }
    expect(screen.getByText(/stroke/i, { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText(/spinal cord injury/i, { selector: "p" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /How privacy works/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /read the full privacy page/i })).toHaveAttribute("href", "/privacy");
    expect(screen.getByRole("link", { name: /not a medical device/i })).toHaveAttribute("href", "/safety");
    expect(screen.getByLabelText("Your message")).toBeInTheDocument();
  });

  it("makes no testimonial, statistic or stock-photo claims", () => {
    const { container } = render(<AboutPage />);
    expect(container.querySelector("img, blockquote")).toBeNull();
    expect(container.textContent).not.toMatch(/\d+\s?%|trusted by|award|testimonial/i);
  });
});

describe("the operator's contact", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["privacy", PrivacyPage],
    ["terms", TermsPage],
  ] as const)("on /%s comes from NEXT_PUBLIC_CONTACT_EMAIL, and the Contact section is left out until it is a plain address", (_name, Page) => {
    vi.stubEnv("NEXT_PUBLIC_CONTACT_EMAIL", "help@onbeat.example");
    const { unmount } = render(<Page />);
    expect(screen.getByText(/help@onbeat\.example/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Contact" })).toBeInTheDocument();
    unmount();
    for (const v of ["", "[me]", "not an address", "a@b.c, d@e.f"]) {
      vi.stubEnv("NEXT_PUBLIC_CONTACT_EMAIL", v);
      const again = render(<Page />);
      expect(screen.queryByRole("heading", { name: "Contact" })).toBeNull();
      expect(document.body.textContent).not.toMatch(/to be filled in|operator at/);
      again.unmount();
    }
  });
});

describe("the pages' frame", () => {
  it("gives the privacy page an On this page list that links to real sections, and Back to top", () => {
    const { container } = render(<PrivacyPage />);
    const nav = screen.getByRole("navigation", { name: "On this page" });
    const links = within(nav).getAllByRole("link");
    expect(links.length).toBeGreaterThan(8);
    for (const a of links) expect(container.querySelector(a.getAttribute("href")!)).not.toBeNull();
    expect(screen.getByRole("link", { name: "Back to top" })).toHaveAttribute("href", "#replies");
  });

  it("marks the page you are on in the footer, and puts the way back to the app on its own line", () => {
    render(<PrivacyPage />);
    const footer = screen.getByRole("contentinfo");
    expect(within(footer).getByRole("link", { name: "Privacy" })).toHaveAttribute("aria-current", "page");
    expect(within(footer).getByRole("link", { name: "Terms" })).not.toHaveAttribute("aria-current");
    expect(within(footer).getByRole("link", { name: "Back to the app" }).parentElement).toBe(footer);
  });

  it("puts the draft note under the title, in one line", () => {
    render(<TermsPage />);
    const h1 = screen.getByRole("heading", { level: 1 });
    const note = screen.getByText("Draft. Not yet checked by a lawyer.");
    expect(h1.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

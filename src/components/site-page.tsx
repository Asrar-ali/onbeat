import Link from "next/link";
import type { ReactNode } from "react";

/** When the pages about OnBeat were last changed. Update this with any change to their text. */
export const LAST_UPDATED_ISO = "2026-11-02";
const LAST_UPDATED_TEXT = "2 November 2026";

/** What every one of these pages says under the title, until someone qualified has reviewed them. */
export const DRAFT_BANNER = "Draft. Not yet checked by a lawyer.";

/** True once someone qualified has reviewed these pages and the operator set NEXT_PUBLIC_LEGAL_REVIEWED to 1 or true. */
function legalReviewed(): boolean {
  const v = process.env.NEXT_PUBLIC_LEGAL_REVIEWED?.trim().toLowerCase();
  return v === "1" || v === "true";
}

/** An email address and nothing else: no brackets, spaces or a second address, so a half-written value never goes live. */
const EMAIL = /^[^\s@<>[\]()]+@[^\s@<>[\]()]+\.[^\s@<>[\]()]+$/;

/**
 * The line on the Privacy and Terms pages that says who to write to: the operator's address once
 * NEXT_PUBLIC_CONTACT_EMAIL is set (see docs/LAUNCH-CHECKLIST.md). Null until then: those pages leave the
 * Contact section out rather than show a placeholder.
 */
export function contactLine(): string | null {
  const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim();
  return email && EMAIL.test(email) ? `You can write to the operator at ${email}.` : null;
}

const LINKS: [label: string, href: string, key: PageKey][] = [
  ["About", "/about", "about"],
  ["Privacy", "/privacy", "privacy"],
  ["Terms", "/terms", "terms"],
  ["Safety", "/safety", "safety"],
];

/** Which of the pages is showing, so its link in the footer can say so. */
export type PageKey = "about" | "privacy" | "terms" | "safety";

const footerLink = "inline-flex min-h-12 items-center text-body font-bold underline underline-offset-4";

/** The id of a Section, from its title unless one is given. */
export const sectionId = (title: string, id?: string) => id ?? title.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/**
 * The frame of the About, Privacy, Terms and Safety pages: the title, a one-line draft note, when the page
 * was last changed, the text, and links to the other pages. These pages are public and static.
 * `contents` (for a long page) adds an "On this page" list of links at the top and "Back to top" at the end.
 * `plain` is for the not-found page: just the title and the text.
 */
export function SitePage({
  title,
  children,
  current,
  contents,
  plain = false,
}: {
  title: string;
  children: ReactNode;
  current?: PageKey;
  contents?: (string | [title: string, id: string])[];
  plain?: boolean;
}) {
  return (
    <div className="mx-auto flex w-full max-w-[46rem] flex-col px-4 py-6 sm:py-8">
      <header className="mb-6 flex items-center gap-4 border-b border-edge pb-4">
        <Link href="/" className="flex min-h-12 items-center gap-2 text-2xl font-extrabold tracking-tight" translate="no">
          <span aria-hidden="true" className="size-3 rounded-full bg-cue shadow-[0_0_0_3px_color-mix(in_srgb,var(--cue)_25%,transparent)]" />
          OnBeat
        </Link>
      </header>
      <main id="replies" tabIndex={-1} className="flex flex-col gap-6 outline-none">
        <h1 className="text-title font-bold text-balance">{title}</h1>
        {!plain && (
          <div className="flex flex-col gap-1">
            {!legalReviewed() && (
              <p className="text-body font-bold">{DRAFT_BANNER}</p>
            )}
            <p className="text-label text-muted">
              Last updated <time dateTime={LAST_UPDATED_ISO}>{LAST_UPDATED_TEXT}</time>
            </p>
          </div>
        )}
        {contents && contents.length > 0 && (
          <nav aria-label="On this page" className="flex flex-col gap-1">
            <p className="text-body font-bold">On this page</p>
            <ul className="flex flex-col">
              {contents.map((entry) => {
                const [t, id] = typeof entry === "string" ? [entry, undefined] : entry;
                return (
                <li key={t}>
                  <a href={`#${sectionId(t, id)}`} className="inline-flex min-h-12 items-center text-body underline underline-offset-4">
                    {t}
                  </a>
                </li>
                );
              })}
            </ul>
          </nav>
        )}
        {children}
        {contents && contents.length > 0 && (
          <a href="#replies" className={`${footerLink} self-start`}>
            Back to top
          </a>
        )}
      </main>
      {!plain && <PageFooter current={current} />}
    </div>
  );
}

/** The foot of these pages: the other pages, then the way back into the app on its own line. */
function PageFooter({ current }: { current?: PageKey }) {
  return (
    <footer className="mt-10 flex flex-col gap-2 border-t-2 border-edge pt-4">
      <nav aria-label="About OnBeat">
        <ul className="flex flex-wrap gap-x-5">
          {LINKS.map(([label, href, key]) => (
            <li key={href}>
              <a
                href={href}
                aria-current={current === key ? "page" : undefined}
                className={`${footerLink} aria-[current=page]:border-b-4 aria-[current=page]:border-cue aria-[current=page]:no-underline`}
              >
                {label}
              </a>
            </li>
          ))}
          <li>
            <a href="/about#feedback" className={footerLink}>
              Send feedback
            </a>
          </li>
        </ul>
      </nav>
      <p className="text-label text-muted">OnBeat is a free pilot.</p>
      <Link href="/" className="inline-flex min-h-12 items-center self-start text-body font-bold underline underline-offset-4">
        Back to the app
      </Link>
    </footer>
  );
}

/** A titled part of a page. */
export function Section({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  const key = sectionId(title, id);
  return (
    <section id={key} aria-labelledby={`${key}-heading`} className="mt-2 flex flex-col gap-3">
      <h2 id={`${key}-heading`} className="text-section font-bold text-balance">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Body text, kept to a readable line length. */
export function P({ children }: { children: ReactNode }) {
  return <p className="max-w-[65ch] text-body">{children}</p>;
}

/** A short list. */
export function Ul({ children }: { children: ReactNode }) {
  return <ul className="flex max-w-[65ch] list-disc flex-col gap-2 pl-6 text-body">{children}</ul>;
}

/** In-text links: padded so the tap area is at least 44 px tall. */
export const inlineLink = "inline-block py-2 font-bold underline underline-offset-4";

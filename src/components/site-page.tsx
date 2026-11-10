import Link from "next/link";
import type { ReactNode } from "react";
import { SiteFooter } from "./site-footer";

/** When the pages about OnBeat were last changed. Update this with any change to their text. */
export const LAST_UPDATED_ISO = "2026-11-02";
const LAST_UPDATED_TEXT = "2 November 2026";

/** What every one of these pages says at the top, until someone qualified has reviewed them. */
export const DRAFT_BANNER = "Draft — needs legal review";

/** True once someone qualified has reviewed these pages and the operator set NEXT_PUBLIC_LEGAL_REVIEWED to 1 or true. */
function legalReviewed(): boolean {
  const v = process.env.NEXT_PUBLIC_LEGAL_REVIEWED?.trim().toLowerCase();
  return v === "1" || v === "true";
}

/** Shown where the operator's own details go, until NEXT_PUBLIC_CONTACT_EMAIL is set (see docs/LAUNCH-CHECKLIST.md). */
export const CONTACT_PLACEHOLDER = "[Operator contact — to be filled in before launch]";

/** An email address and nothing else: no brackets, spaces or a second address, so a half-written value never goes live. */
const EMAIL = /^[^\s@<>[\]()]+@[^\s@<>[\]()]+\.[^\s@<>[\]()]+$/;

/** The line on the Privacy and Terms pages that says who to write to: the operator's address once set, else the placeholder. */
export function contactLine(): string {
  const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim();
  return email && EMAIL.test(email) ? `You can write to the operator at ${email}.` : CONTACT_PLACEHOLDER;
}

/**
 * The frame of the About, Privacy, Terms and Safety pages: a draft banner, the title, when the page
 * was last changed, the text, and links to the other pages. These pages are public and static.
 */
export function SitePage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[46rem] flex-col px-4 py-6 sm:py-8">
      <header className="mb-6 flex items-center gap-4 border-b border-edge pb-4">
        <Link href="/" className="flex min-h-12 items-center gap-2 text-2xl font-extrabold tracking-tight" translate="no">
          <span aria-hidden="true" className="size-3 rounded-full bg-cue shadow-[0_0_0_3px_color-mix(in_srgb,var(--cue)_25%,transparent)]" />
          OnBeat
        </Link>
      </header>
      <main id="replies" tabIndex={-1} className="flex flex-col gap-6 outline-none">
        {!legalReviewed() && (
          <p className="rounded-card border-2 border-cue bg-surface px-4 py-3 text-body">
            <strong>{DRAFT_BANNER}.</strong> This page says what OnBeat does today. It has not been checked by a lawyer yet.
          </p>
        )}
        <h1 className="text-title font-bold text-balance">{title}</h1>
        <p className="text-label text-muted">
          Last updated <time dateTime={LAST_UPDATED_ISO}>{LAST_UPDATED_TEXT}</time>
        </p>
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

/** A titled part of a page. */
export function Section({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id ?? title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-heading`} className="mt-2 flex flex-col gap-3">
      <h2 id={`${id ?? title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-heading`} className="text-section font-bold text-balance">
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

export const inlineLink = "font-bold underline underline-offset-4";

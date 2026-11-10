import Link from "next/link";

const LINKS: [label: string, href: string][] = [
  ["About", "/about"],
  ["Privacy", "/privacy"],
  ["Terms", "/terms"],
  ["Safety", "/safety"],
];

const link = "inline-flex min-h-12 items-center text-body font-bold underline underline-offset-4";

/**
 * Links to the pages about OnBeat. `newTab` is for places inside the app (Settings, first-run setup),
 * so reading a page never closes a conversation. Plain links, not client navigation: a full load is
 * what the offline worker answers from its stored copy. (Only the way back to the app is a Link.)
 */
export function SiteLinks({ newTab = false, feedback = false, className = "" }: { newTab?: boolean; feedback?: boolean; className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-x-5 ${className}`}>
      {[...LINKS, ...(feedback ? ([["Send feedback", "/about#feedback"]] as typeof LINKS) : [])].map(([label, href]) => (
        <li key={href}>
          <PageLink href={href} newTab={newTab} className={link}>
            {label}
          </PageLink>
        </li>
      ))}
    </ul>
  );
}

/** A link to one of these pages. In a new tab, its name says so. */
export function PageLink({ href, newTab = false, className, children }: { href: string; newTab?: boolean; className?: string; children: string }) {
  return (
    <a href={href} className={className} {...(newTab ? { target: "_blank", rel: "noopener", "aria-label": `${children} (opens in a new tab)` } : {})}>
      {children}
    </a>
  );
}

/** The foot of the About, Privacy, Terms and Safety pages. */
export function SiteFooter() {
  return (
    <footer className="mt-10 flex flex-col gap-2 border-t-2 border-edge pt-4">
      <nav aria-label="About OnBeat">
        <SiteLinks />
      </nav>
      <p className="text-label text-muted">
        OnBeat is a free pilot. <Link href="/" className="font-bold underline underline-offset-4">
          Back to the app
        </Link>
      </p>
    </footer>
  );
}

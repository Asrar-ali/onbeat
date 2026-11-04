import { fetchWithSession } from "@/lib/session-client";
import { reportFromError, type ErrorReport } from "./scrub";
import { APP_VERSION } from "./version";

/** A page that loops on an error must not send a report per turn of the loop. */
const MAX_REPORTS_PER_PAGE = 5;

const sent = new Set<string>();

/** Forgets what was sent. For tests. */
export function resetReports(): void {
  sent.clear();
}

/** Messages that browsers raise for harmless reasons and that say nothing is broken. */
const NOISE = /ResizeObserver loop|The operation was aborted|AbortError/i;

/**
 * Tells the server that something broke here: the error's name, its message with anything that could
 * be content taken out, the stack as file:line, the page path and the version (see scrub.ts). It
 * never sends the conversation, the screen or what the person typed. It sends one report a page for
 * the same error, at most five a page, and a failure to send is ignored. Returns the report it sent,
 * or null when it sent none.
 */
export function reportError(error: unknown, route?: string): ErrorReport | null {
  if (typeof window === "undefined") return null;
  const report = reportFromError(error, route ?? window.location.pathname, APP_VERSION);
  if (NOISE.test(`${report.name} ${report.message}`)) return null;
  const key = `${report.name}|${report.message}|${report.stack[0] ?? ""}`;
  if (sent.has(key) || sent.size >= MAX_REPORTS_PER_PAGE) return null;
  sent.add(key);
  void fetchWithSession("/api/report", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(report),
    credentials: "same-origin",
    keepalive: true,
  }).catch(() => {});
  return report;
}

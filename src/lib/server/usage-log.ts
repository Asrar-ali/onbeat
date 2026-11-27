import type { QuotaRoute } from "./quota";

/** The routes whose use is counted per access code (the ones with a daily cap). */
const TRACKED: ReadonlySet<QuotaRoute> = new Set<QuotaRoute>(["suggest", "keywords", "speak", "agent", "document", "assist", "learn", "notes-from-document", "transcribe"]);

/** The one line written for a request: the code's label and the route name. Never text, audio or an address. */
export function usageLogLine(label: string, route: string): string {
  return `[onbeat-usage] code=${label} route=${route}`;
}

/**
 * Writes one usage line to the server log for a request to a capped route made with an access code, so the
 * operator can see how often each code is used. Does nothing without a label, on other routes, or when USAGE_LOG=0.
 */
export function logUsage(label: string | undefined, route: QuotaRoute, env: Record<string, string | undefined> = process.env): void {
  if (!label || !TRACKED.has(route) || env.USAGE_LOG === "0") return;
  console.log(usageLogLine(label, route));
}

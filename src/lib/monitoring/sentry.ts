import type { ErrorReport } from "./scrub";

/**
 * Sentry without its SDK: when SENTRY_DSN is set, a report that has already been scrubbed (scrub.ts)
 * is sent to the project's envelope endpoint with one fetch. The event is built here from the
 * report's fields only, so nothing else (a request, a header, an address, a cookie) can ride along;
 * Sentry sees this server's address, never the person's. A failure is ignored: monitoring must not
 * break or slow the app, and nothing is logged about it.
 */

const TIMEOUT_MS = 2000;

export interface SentryTarget {
  key: string;
  endpoint: string;
}

/** The public key and envelope address in a DSN (https://<key>@<host>/<project number>), or null. */
export function parseDsn(dsn: string | undefined): SentryTarget | null {
  if (!dsn) return null;
  try {
    const url = new URL(dsn);
    const project = url.pathname.replace(/^\/+|\/+$/g, "");
    if (url.protocol !== "https:" || !url.username || !/^\d+$/.test(project)) return null;
    return { key: decodeURIComponent(url.username), endpoint: `${url.origin}/api/${project}/envelope/` };
  } catch {
    return null;
  }
}

/** The request that reports `report` to Sentry. */
export function sentryEnvelope(
  report: ErrorReport,
  target: SentryTarget,
  opts: { now?: () => Date; id?: () => string } = {},
): { body: string; headers: Record<string, string> } {
  const when = (opts.now ?? (() => new Date()))();
  const id = (opts.id ?? (() => crypto.randomUUID().replaceAll("-", "")))();
  const frames = report.stack
    .map((frame) => {
      const at = frame.lastIndexOf(":");
      return { filename: frame.slice(0, at), lineno: Number(frame.slice(at + 1)) };
    })
    .reverse();
  const event = {
    event_id: id,
    timestamp: Math.floor(when.getTime() / 1000),
    platform: "javascript",
    level: "error",
    release: report.appVersion,
    tags: { route: report.route },
    exception: { values: [{ type: report.name, value: report.message, stacktrace: { frames } }] },
  };
  return {
    body: [{ event_id: id, sent_at: when.toISOString() }, { type: "event" }, event].map((part) => JSON.stringify(part)).join("\n") + "\n",
    headers: {
      "content-type": "application/x-sentry-envelope",
      "x-sentry-auth": `Sentry sentry_version=7, sentry_key=${target.key}, sentry_client=onbeat-report/1`,
    },
  };
}

/** Sends a scrubbed report to Sentry when SENTRY_DSN is set. Resolves either way and never throws. */
export async function forwardToSentry(
  report: ErrorReport,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const target = parseDsn(env.SENTRY_DSN);
  if (!target) return;
  try {
    const { body, headers } = sentryEnvelope(report, target);
    const res = await fetchImpl(target.endpoint, { method: "POST", headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    await res.body?.cancel().catch(() => {});
  } catch {
    // Monitoring is a bonus.
  }
}

/**
 * Makes an error report safe to keep. An error message can carry what the person typed or what was
 * said ("Unexpected token 'hello'"), so a report holds only: the error's name, its message with
 * anything that could be content taken out, the stack as file:line, the page path and the app's
 * version. Everything here is applied on the device before a report is sent, and again on the server
 * before it is logged or forwarded, so a report from anywhere else is held to the same rules.
 * No function here logs or sends anything.
 */

export interface ErrorReport {
  name: string;
  message: string;
  /** `file:line`, innermost frame first. */
  stack: string[];
  route: string;
  appVersion: string;
}

const MESSAGE_MAX = 200;
const LONG_MESSAGE = 80;
const FRAMES_MAX = 10;
/** A message is cut to this many characters before any of the work below, so a huge one costs nothing. */
const INPUT_MAX = 2000;

// Quotes as other languages write them go first, so a German closing mark is not paired with an English one.
const QUOTED = [/„[^“”]*[“”]/g, /‚[^‘’]*[‘’]/g, /«[^»]*»/g, /»[^«]*«/g, /「[^」]*」/g, /『[^』]*』/g, /"[^"]*"/g, /(?<![A-Za-z0-9])'[^']*'/g, /`[^`]*`/g, /\u201C[^\u201D]*\u201D/g, /\u2018[^\u2019]*\u2019/g];
/** A quote that is opened and never closed hides everything after it. */
const UNCLOSED_QUOTE = /(?:["`\u201C\u2018\u201E\u201A\u00AB\u00BB\u300C\u300E]|(?<![A-Za-z0-9])')[\s\S]*$/;
const EMAIL = /[^\s@"'<>()[\]]+@[^\s@"'<>()[\]]+\.[A-Za-z]{2,}/g;
/** Digit groups joined by spaces, dots, dashes or brackets: +1 (807) 555-0199, 807.555.0199. */
const PHONE = /\+?\(?\d{1,4}\)?(?:[\s.-]+\(?\d{1,4}\)?){2,}/g;
const DIGIT_RUN = /\d{3,}/g;

/**
 * A message with quoted strings, email addresses, phone numbers and runs of three or more digits
 * replaced by [text], [email], [phone] and [n]. A message of more than 80 characters also loses
 * everything after its first colon, where error messages put the detail. At most 200 characters.
 */
export function scrubMessage(message: unknown): string {
  if (typeof message !== "string") return "";
  let text = message.slice(0, INPUT_MAX);
  if (message.length > LONG_MESSAGE) {
    const colon = text.indexOf(":");
    if (colon >= 0) text = text.slice(0, colon + 1);
  }
  for (const quoted of QUOTED) text = text.replace(quoted, "[text]");
  text = text.replace(UNCLOSED_QUOTE, "[text]");
  text = text.replace(EMAIL, "[email]").replace(PHONE, "[phone]").replace(DIGIT_RUN, "[n]");
  return text.trim().slice(0, MESSAGE_MAX);
}

/** The error's name when it looks like one (TypeError, ChunkLoadError), otherwise "Error". */
export function scrubName(name: unknown): string {
  return typeof name === "string" && /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(name) ? name : "Error";
}

/** The page's path: no query, no fragment, no origin, and a partner room's code (its key) never. */
export function scrubRoute(route: unknown): string {
  if (typeof route !== "string" || !route.startsWith("/")) return "/";
  const path = route.slice(0, 200).split(/[?#]/)[0];
  if (/^\/p\//.test(path)) return "/p/[code]";
  const clean = path.replace(/%[0-9A-Fa-f]{2}/g, "").replace(/[^A-Za-z0-9/_.[\]-]/g, "").replace(DIGIT_RUN, "[n]").slice(0, 60);
  return clean.startsWith("/") ? clean : "/";
}

/** The location at the end of a frame: `file:line` or `file:line:column`, with an optional closing bracket. */
const LOCATION = /(\S+?):(\d+)(?::\d+)?\)?$/;
/** A chrome (V8) frame line: "at fn (location)" or "at location". */
const V8_FRAME = /^\s*at\s+(.+)$/;
/** A Firefox or Safari frame line: "fn@location", "@location", "global code@location". */
const AT_FRAME = /^[^@]*@(\S+)$/;
/** What a frame's file looks like: a script (or markup) file, something under /_next/, or a webpack module. */
const FILE_LIKE = /\.(?:[cm]?[jt]sx?|html?|wasm|vue|svelte)$|\/_next\/|^webpack-internal:/i;
/** A frame this module could have made: a path made of file characters, a colon and a line number. */
const FRAME_OUT = /^([\w./@()[\]%~+-]{1,200}):\d{1,7}$/;

/** The file part of a frame cleaned to a path, or null when it is not a file (message text such as "10:30" or "mum:7" is not). */
function frameFile(raw: string): string | null {
  let file = raw.replace(/^\(/, "").replaceAll("\\", "/");
  file = file.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "").split(/[?#]/)[0];
  // A folder on the device (C:/Users/…) says who the person is: keep the file's name only.
  if (/^[A-Za-z]:\//.test(file)) file = file.slice(file.lastIndexOf("/") + 1);
  file = file.replace(/[^\w./@()[\]%~+-]/g, "");
  return file && FILE_LIKE.test(file) ? file : null;
}

/**
 * `file:line` for each frame of a stack trace, at most 10. Only lines shaped like a frame count
 * ("at …" in chrome, "fn@url:line:col" in Firefox and Safari, or a bare "url:line:col"), and only
 * when what they point to looks like a file, so the message that opens a chrome stack ("Error:
 * meeting at 10:30") never becomes a frame. Function names, columns, origins and query strings are dropped.
 */
export function scrubStack(stack: unknown): string[] {
  if (typeof stack !== "string") return [];
  const lines = stack.slice(0, 20_000).split("\n");
  // A stack with "at" lines is chrome's: its other lines are the message, even when one looks like "fn@file.js:3".
  const v8 = lines.some((line) => V8_FRAME.test(line));
  const frames: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    const rest = v8 ? V8_FRAME.exec(line)?.[1] : (AT_FRAME.exec(line)?.[1] ?? line);
    const match = rest === undefined ? null : LOCATION.exec(rest.trim());
    const file = match ? frameFile(match[1]) : null;
    if (!match || !file) continue;
    frames.push(`${file}:${match[2]}`);
    if (frames.length === FRAMES_MAX) break;
  }
  return frames;
}

/** True for a string this module could have made: file:line with a file-like path. */
function isFrame(frame: string): boolean {
  const match = FRAME_OUT.exec(frame);
  return match !== null && FILE_LIKE.test(match[1]);
}

/** A report from the app, scrubbed again, or null when it is not a report. Fields it does not know are dropped. */
export function sanitizeReport(input: unknown): ErrorReport | null {
  if (typeof input !== "object" || input === null || Array.isArray(input)) return null;
  const r = input as Record<string, unknown>;
  if (typeof r.message !== "string") return null;
  const frames = Array.isArray(r.stack) ? r.stack.filter((f): f is string => typeof f === "string" && isFrame(f)).slice(0, FRAMES_MAX) : [];
  return {
    name: scrubName(r.name),
    message: scrubMessage(r.message),
    stack: frames,
    route: scrubRoute(r.route),
    appVersion: typeof r.appVersion === "string" && /^[\w.+-]{1,40}$/.test(r.appVersion) ? r.appVersion : "unknown",
  };
}

/** The one line a report becomes in the server log. */
export function reportLine(report: ErrorReport): string {
  return JSON.stringify({ name: report.name, message: report.message, stack: report.stack, route: report.route, appVersion: report.appVersion });
}

/** The stack without the line(s) that open it, "Name: message", which are the message and may run over several lines. */
function withoutHeader(e: Error | null): string | undefined {
  if (!e || typeof e.stack !== "string") return undefined;
  const header = `${e.name}: ${e.message}`;
  return e.stack.startsWith(header) ? e.stack.slice(header.length) : e.stack;
}

/** A report made from a caught value, for the app to send. `stack` is what `Error.stack` holds. */
export function reportFromError(error: unknown, route: string, appVersion: string): ErrorReport {
  const e = error instanceof Error ? error : null;
  return {
    name: scrubName(e?.name),
    message: scrubMessage(e ? e.message : typeof error === "string" ? error : ""),
    stack: scrubStack(withoutHeader(e)),
    route: scrubRoute(route),
    appVersion,
  };
}

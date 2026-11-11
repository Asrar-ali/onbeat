// Reading the model's output, by hand and with no schema library, because the browser does it (src/lib/suggest/client.ts).
// The request schema stays in protocol.ts, which only the server loads.

export type ParsedLine =
  | { kind: "reply"; text: string; noteIds: string[] }
  | { kind: "reactions"; ids: string[] }
  | { kind: "invalid"; raw: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStrings = (v: unknown, max = Infinity): v is string[] => Array.isArray(v) && v.length <= max && v.every((x) => typeof x === "string");

/** A reply: trimmed before the length check, so a reply of only spaces is invalid rather than a blank button. */
function replyText(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length >= 1 && t.length <= 200 ? t : null;
}

/** `notes` may be left out (then none); when there, it must be a list of strings. */
function noteIds(v: unknown): string[] | null {
  if (v === undefined) return [];
  return isStrings(v) ? v : null;
}

/** One item of a {"replies": [...]} wrapper: a bare string, or an object with `reply` or `text`. */
function wrapperItem(item: unknown): { text: string; notes: string[] } | null {
  const bare = replyText(item);
  if (bare !== null) return { text: bare, notes: [] };
  if (!isObject(item)) return null;
  for (const key of ["reply", "text"]) {
    const text = replyText(item[key]);
    const notes = noteIds(item.notes);
    if (text !== null && notes) return { text, notes };
  }
  return null;
}

/**
 * Parses one JSON object from the model. A reply line, a reactions line or junk gives one
 * entry. A {"replies": [...]} wrapper gives one entry per item, then a reactions entry if
 * the wrapper has one. A top-level notes array is ignored: it cannot be tied to a reply.
 */
export function parseObject(raw: string): ParsedLine[] {
  const line = raw.trim();
  if (!line) return [];
  if (!line.startsWith("{")) return [{ kind: "invalid", raw: line }];
  let json: unknown;
  try {
    json = JSON.parse(line);
  } catch {
    return [{ kind: "invalid", raw: line }];
  }
  if (!isObject(json)) return [{ kind: "invalid", raw: line }];
  const text = replyText(json.reply);
  const notes = noteIds(json.notes);
  if (text !== null && notes) return [{ kind: "reply", text, noteIds: notes }];
  if (Array.isArray(json.replies) && (json.reactions === undefined || isStrings(json.reactions, 4))) {
    const out: ParsedLine[] = json.replies.map((item) => {
      const parsed = wrapperItem(item);
      return parsed ? { kind: "reply" as const, text: parsed.text, noteIds: parsed.notes } : { kind: "invalid" as const, raw: JSON.stringify(item) };
    });
    if (json.reactions !== undefined) out.push({ kind: "reactions", ids: json.reactions as string[] });
    // An empty wrapper is junk, so the client can retry, unless it still carries reactions.
    return out.length ? out : [{ kind: "invalid", raw: line }];
  }
  if (isStrings(json.reactions, 4)) return [{ kind: "reactions", ids: json.reactions }];
  return [{ kind: "invalid", raw: line }];
}

export function parseLine(raw: string): ParsedLine | null {
  return parseObject(raw)[0] ?? null;
}

const FENCE = /^`{3}[\w-]*$/;

/**
 * Reads model output as a stream of JSON objects, whatever the line breaks: models
 * sometimes pretty-print an object over several lines or wrap the output in a
 * markdown fence. Each top-level object is emitted as soon as its closing brace
 * arrives. Text between objects is reported line by line through onStray, except
 * blank lines and fences. flush() emits a cut-off last object, so it can be counted
 * as invalid.
 */
export function createObjectSplitter(onObject: (json: string) => void, onStray: (text: string) => void = () => {}) {
  let current = "";
  let stray = "";
  let depth = 0;
  let inString = false;
  let escaped = false;

  const endStray = () => {
    const t = stray.trim();
    stray = "";
    if (t && !FENCE.test(t)) onStray(t);
  };

  return {
    push(chunk: string) {
      for (const c of chunk) {
        if (depth === 0) {
          if (c === "{") {
            endStray();
            current = "{";
            depth = 1;
          } else if (c === "\n") {
            endStray();
          } else {
            stray += c;
          }
          continue;
        }
        current += c;
        if (inString) {
          if (escaped) escaped = false;
          else if (c === "\\") escaped = true;
          else if (c === '"') inString = false;
        } else if (c === '"') {
          inString = true;
        } else if (c === "{") {
          depth++;
        } else if (c === "}") {
          depth--;
          if (depth === 0) {
            onObject(current);
            current = "";
          }
        }
      }
    },
    flush() {
      if (depth > 0 && current.trim()) onObject(current);
      endStray();
      current = "";
      depth = 0;
      inString = false;
      escaped = false;
    },
  };
}

// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * What users say, and what the other person says, must never reach a server log. A static scan
 * can't tell a request-derived value from any other, so the rule is stricter than that:
 * console.log/info/debug (and any other use of `console`) are not allowed in server code, and
 * console.warn/error may only be given plain string literals. Anything else belongs in the
 * response, not the log.
 */
const STATIC_ARGS = /^\s*(?:(?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`$\\]|\\.)*`)\s*,?\s*)+$/;

/** What is wrong with the console use in `source`, one line per problem. */
export function consoleProblems(source: string): string[] {
  const problems: string[] = [];
  const lines = source.split("\n");
  const offsets: number[] = [];
  lines.reduce((at, line, i) => ((offsets[i] = at), at + line.length + 1), 0);
  for (const match of source.matchAll(/\bconsole\b/g)) {
    const at = match.index!;
    const lineNo = offsets.findLastIndex((o) => o <= at);
    const before = lines[lineNo].slice(0, at);
    const trimmed = lines[lineNo].trimStart();
    // Comments may talk about the console.
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*") || before.includes("//")) continue;
    const call = /^\s*\.\s*(warn|error)\s*\(/.exec(source.slice(at + "console".length));
    const where = `line ${lineNo + 1}: ${trimmed.slice(0, 60)}`;
    if (!call) {
      problems.push(`${where} (only console.warn and console.error with plain text are allowed)`);
      continue;
    }
    // The arguments, up to the matching parenthesis.
    const start = at + "console".length + call[0].length;
    let depth = 1;
    let quote = "";
    let i = start;
    for (; i < source.length && depth > 0; i++) {
      const c = source[i];
      if (quote) {
        if (c === "\\") i++;
        else if (c === quote) quote = "";
      } else if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "(") depth++;
      else if (c === ")") depth--;
    }
    if (!STATIC_ARGS.test(source.slice(start, i - 1))) problems.push(`${where} (arguments must be plain string literals)`);
  }
  return problems;
}

/**
 * The ONE place a client's error may reach the server log: the scrubbed error report. It is a single
 * call with a fixed prefix, and `line` must be `reportLine(report)` where `report` came out of
 * `sanitizeReport` (name, message with quotes/emails/phones/digit runs removed, file:line frames, page
 * path, version: see src/lib/monitoring/scrub.ts). Nothing else in that file, or anywhere else, may log.
 */
const SCRUBBED_REPORT_LOG = {
  file: "src/app/api/report/route.ts",
  call: 'console.error("[onbeat-report]", line)',
  line: "const line = reportLine(report);",
  report: "const report = sanitizeReport(data);",
};

/** The two other calls that may log, each a fixed-format line from a function that is given no request content (see their own tests). */
const OTHER_ALLOWED_CALLS: Record<string, string> = {
  "src/lib/server/session.ts": "console.error(accessProblemMessage(problems))",
  "src/lib/server/usage-log.ts": "console.log(usageLogLine(label, route))",
};

const root = fileURLToPath(new URL("../../..", import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => join(dir, f));
}

/** Everything that handles a request: the routes, the server library, the proxy, and the model-facing code beside the feature libraries. */
function serverFiles(): string[] {
  const libServers = sourceFiles("src/lib").filter((f) => /[\\/]server\.ts$/.test(f));
  return [...sourceFiles("src/app/api"), ...sourceFiles("src/lib/server"), ...sourceFiles("src/lib/monitoring"), ...libServers, ...sourceFiles("src/harness"), "src/proxy.ts"];
}

describe("server code never logs what people say", () => {
  it("scans the routes and the server library", () => {
    const files = serverFiles().map((f) => relative(".", f).replaceAll("\\", "/"));
    for (const route of ["suggest", "transcribe", "speak", "learn", "assist", "notes-from-document", "warm", "agent", "keywords", "document", "feedback", "partner", "partner/[code]", "voices", "access"]) expect(files).toContain(`src/app/api/${route}/route.ts`);
    expect(files).toEqual(expect.arrayContaining(["src/harness/partner/room.ts", "src/harness/partner/stream.ts"]));
    expect(files).toEqual(expect.arrayContaining(["src/lib/server/guard.ts", "src/lib/server/providers.ts", "src/lib/server/document-reading.ts", "src/proxy.ts"]));
    // The agent: its runtime, the policy layer and the tools.
    for (const dir of ["agent", "policy", "tools"]) expect(files.some((f) => f.startsWith(`src/harness/${dir}/`)), dir).toBe(true);
    expect(files).toEqual(expect.arrayContaining(["src/harness/agent/runtime.ts", "src/harness/policy/gate.ts", "src/harness/tools/core.ts", "src/harness/tools/documents.ts", "src/harness/tools/appointments.ts", "src/harness/packs/packs.ts", "src/harness/emergency/store.ts"]));
    // The no-invention gate and the document-note checks see the person's words and a document's text.
    expect(files).toEqual(expect.arrayContaining(["src/harness/policy/grounding.ts", "src/harness/agent/claims.ts", "src/app/api/notes-from-document/validate.ts"]));
  });

  it("finds no console.log, console.info or console.debug, and no logged value that came from a request", () => {
    const found = serverFiles().flatMap((f) => {
      const name = f.replaceAll("\\", "/");
      let source = readFileSync(join(root, f), "utf8");
      // The scrubbed report's own log call is the one allowed exception (see SCRUBBED_REPORT_LOG).
      if (name === SCRUBBED_REPORT_LOG.file) source = source.replace(SCRUBBED_REPORT_LOG.call, "void 0");
      const allowed = OTHER_ALLOWED_CALLS[name];
      if (allowed) source = source.replace(allowed, "void 0");
      return consoleProblems(source).map((p) => `${name} ${p}`);
    });
    expect(found).toEqual([]);
  });

  it("allows the scrubbed error report to be logged by exactly one call, and its line comes from the scrubber", () => {
    const source = readFileSync(join(root, SCRUBBED_REPORT_LOG.file), "utf8");
    expect(source.split(SCRUBBED_REPORT_LOG.call)).toHaveLength(2);
    expect(source).toContain(SCRUBBED_REPORT_LOG.line);
    expect(source).toContain(SCRUBBED_REPORT_LOG.report);
    // `line` is assigned once, and `report` once.
    expect(source.match(/\bline\s*=[^=]/g)).toHaveLength(1);
    expect(source.match(/\breport\s*=[^=]/g)).toHaveLength(1);
  });

  it("scans the monitoring code too: the scrubber, the Sentry sender, the report and health routes", () => {
    const files = serverFiles().map((f) => f.replaceAll("\\", "/"));
    expect(files).toEqual(expect.arrayContaining(["src/lib/monitoring/scrub.ts", "src/lib/monitoring/sentry.ts", "src/app/api/report/route.ts", "src/app/api/health/route.ts"]));
  });

  describe("the scan itself", () => {
    it("flags log, info and debug however they are called", () => {
      expect(consoleProblems('console.log("hi");')).toHaveLength(1);
      expect(consoleProblems("console.info(body.text)")).toHaveLength(1);
      expect(consoleProblems("console.debug(parsed)")).toHaveLength(1);
      expect(consoleProblems("const { log } = console;\nlog(prompt)")).toHaveLength(1);
      expect(consoleProblems("console['log'](prompt)")).toHaveLength(1);
    });

    it("flags warn and error given anything but plain text", () => {
      expect(consoleProblems("console.error(err)")).toHaveLength(1);
      expect(consoleProblems("console.warn(`bad line: ${line}`)")).toHaveLength(1);
      expect(consoleProblems('console.error("failed for " + request.url)')).toHaveLength(1);
      expect(consoleProblems('console.warn("a", body)')).toHaveLength(1);
      expect(consoleProblems("console.error(\n  req.text(),\n)")).toHaveLength(1);
    });

    it("still flags the report route's call when it logs anything but the scrubbed line", () => {
      const source = 'console.error("[onbeat-report]", body.message)';
      expect(consoleProblems(source)).toHaveLength(1);
      expect(source.replace(SCRUBBED_REPORT_LOG.call, "void 0")).toBe(source);
    });

    it("allows warn and error with plain text, and comments about the console", () => {
      expect(consoleProblems('console.warn("SESSION_SECRET is not set (use a long one).");')).toEqual([]);
      expect(consoleProblems("console.error(`The store did not answer.`)")).toEqual([]);
      expect(consoleProblems('console.warn(\n  "one",\n  "two",\n);')).toEqual([]);
      expect(consoleProblems("// never console.log the prompt\n/**\n * console.info is banned\n */\nconst x = 1; // console.debug")).toEqual([]);
    });
  });
});

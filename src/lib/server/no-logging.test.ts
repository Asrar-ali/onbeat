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

const root = fileURLToPath(new URL("../../..", import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => join(dir, f));
}

/** Everything that handles a request: the routes, the server library, the proxy, and the model-facing code beside the feature libraries. */
function serverFiles(): string[] {
  const libServers = sourceFiles("src/lib").filter((f) => /[\\/]server\.ts$/.test(f));
  return [...sourceFiles("src/app/api"), ...sourceFiles("src/lib/server"), ...libServers, ...sourceFiles("src/harness"), "src/proxy.ts"];
}

describe("server code never logs what people say", () => {
  it("scans the routes and the server library", () => {
    const files = serverFiles().map((f) => relative(".", f).replaceAll("\\", "/"));
    for (const route of ["suggest", "transcribe", "speak", "learn", "assist", "notes-from-document", "warm", "agent", "keywords", "document", "feedback", "partner", "partner/[code]"]) expect(files).toContain(`src/app/api/${route}/route.ts`);
    expect(files).toEqual(expect.arrayContaining(["src/harness/partner/room.ts", "src/harness/partner/stream.ts"]));
    expect(files).toEqual(expect.arrayContaining(["src/lib/server/guard.ts", "src/lib/server/providers.ts", "src/lib/server/document-reading.ts", "src/proxy.ts"]));
    // The agent: its runtime, the policy layer and the tools.
    for (const dir of ["agent", "policy", "tools"]) expect(files.some((f) => f.startsWith(`src/harness/${dir}/`)), dir).toBe(true);
    expect(files).toEqual(expect.arrayContaining(["src/harness/agent/runtime.ts", "src/harness/policy/gate.ts", "src/harness/tools/core.ts", "src/harness/tools/documents.ts", "src/harness/tools/appointments.ts", "src/harness/packs/packs.ts", "src/harness/emergency/store.ts"]));
  });

  it("finds no console.log, console.info or console.debug, and no logged value that came from a request", () => {
    const found = serverFiles().flatMap((f) => consoleProblems(readFileSync(join(root, f), "utf8")).map((p) => `${f.replaceAll("\\", "/")} ${p}`));
    expect(found).toEqual([]);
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

    it("allows warn and error with plain text, and comments about the console", () => {
      expect(consoleProblems('console.warn("SESSION_SECRET is not set (use a long one).");')).toEqual([]);
      expect(consoleProblems("console.error(`The store did not answer.`)")).toEqual([]);
      expect(consoleProblems('console.warn(\n  "one",\n  "two",\n);')).toEqual([]);
      expect(consoleProblems("// never console.log the prompt\n/**\n * console.info is banned\n */\nconst x = 1; // console.debug")).toEqual([]);
    });
  });
});

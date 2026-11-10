import { describe, expect, it } from "vitest";
import { reportFromError, reportLine, sanitizeReport, scrubMessage, scrubName, scrubRoute, scrubStack } from "./scrub";

describe("scrubMessage", () => {
  it("removes quoted strings of every kind", () => {
    expect(scrubMessage('Unexpected token "hello world" in JSON')).toBe("Unexpected token [text] in JSON");
    expect(scrubMessage("Cannot read 'my secret plan' of undefined")).toBe("Cannot read [text] of undefined");
    expect(scrubMessage("Bad value `pick me up at six`")).toBe("Bad value [text]");
    expect(scrubMessage("Bad value \u201Cpick me up\u201D here")).toBe("Bad value [text] here");
  });

  it("removes quotes written the way other languages write them", () => {
    expect(scrubMessage("Bad «je t'aime» here")).toBe("Bad [text] here");
    expect(scrubMessage("Bad »jeg elsker dig« here")).toBe("Bad [text] here");
    expect(scrubMessage("Bad „ich liebe dich“ here")).toBe("Bad [text] here");
    expect(scrubMessage("Bad ‚ich liebe dich‘ here")).toBe("Bad [text] here");
    expect(scrubMessage("Bad 「愛してる」 here")).toBe("Bad [text] here");
    expect(scrubMessage("Bad 『愛してる』 here")).toBe("Bad [text] here");
    expect(scrubMessage("Bad «never closed")).toBe("Bad [text]");
    expect(scrubMessage("Bad 「never closed")).toBe("Bad [text]");
  });

  it("removes a quote that is never closed, and what follows it", () => {
    expect(scrubMessage('Unexpected end: "I need hel')).toBe("Unexpected end: [text]");
  });

  it("leaves an apostrophe inside a word alone", () => {
    expect(scrubMessage("can't read the file, it doesn't exist")).toBe("can't read the file, it doesn't exist");
  });

  it("removes email addresses", () => {
    expect(scrubMessage("Failed for jo.smith+x@example.co.uk today")).toBe("Failed for [email] today");
  });

  it("removes phone numbers", () => {
    expect(scrubMessage("Call +1 (807) 555-0199 failed")).toBe("Call [phone] failed");
    expect(scrubMessage("Rang 807-555-0199.")).toBe("Rang [phone].");
  });

  it("removes runs of three or more digits and keeps shorter ones", () => {
    expect(scrubMessage("User 1235850 at line 12 and 999")).toBe("User [n] at line 12 and [n]");
    expect(scrubMessage("Item 42 of 99")).toBe("Item 42 of 99");
  });

  it("removes anything after a colon when the message is longer than 80 characters", () => {
    const long = `Something about the network layer went wrong while fetching the thing: ${"the person said hello ".repeat(5)}`;
    expect(long.length).toBeGreaterThan(80);
    expect(scrubMessage(long)).toBe("Something about the network layer went wrong while fetching the thing:");
  });

  it("keeps a colon in a message of 80 characters or fewer", () => {
    expect(scrubMessage("Failed to fetch: network down")).toBe("Failed to fetch: network down");
    const eighty = `${"a".repeat(70)}: bcdefg`;
    expect(eighty).toHaveLength(78);
    expect(scrubMessage(eighty)).toBe(eighty);
  });

  it("caps the length", () => {
    expect(scrubMessage("x".repeat(500)).length).toBeLessThanOrEqual(200);
  });

  it("does the same thing twice (the server scrubs what the app already scrubbed)", () => {
    const once = scrubMessage('Bad "x y z" for a@b.co at 12345 or +1 807 555 0199');
    expect(scrubMessage(once)).toBe(once);
  });

  it("copes with an empty or odd value", () => {
    expect(scrubMessage("")).toBe("");
    expect(scrubMessage(undefined as unknown as string)).toBe("");
  });
});

describe("scrubStack", () => {
  it("keeps only file:line from a Chrome stack, without function names, columns or query strings", () => {
    const stack = [
      "Error: the secret words",
      "    at Reply (https://onbeat.test/_next/static/chunks/app-1a2b.js:10:20)",
      "    at https://onbeat.test/_next/static/chunks/main.js:3:4",
      "    at render (https://onbeat.test/_next/static/chunks/x.js?v=abc:5:6)",
    ].join("\n");
    expect(scrubStack(stack)).toEqual(["/_next/static/chunks/app-1a2b.js:10", "/_next/static/chunks/main.js:3", "/_next/static/chunks/x.js:5"]);
  });

  it("drops function names, origins, query strings and Windows folders", () => {
    expect(scrubStack(String.raw`    at secretFunction (C:\Users\jo\proj\src\a.ts:7:8)`)).toEqual(["a.ts:7"]);
  });

  it("never passes message text as a frame: only lines shaped like frames count, and only for a file", () => {
    const chrome = "Error: meeting at 10:30\n    at f (https://x/_next/static/chunks/a.js:1:2)";
    expect(scrubStack(chrome)).toEqual(["/_next/static/chunks/a.js:1"]);
    expect(scrubStack("Error: my plan is mum:7\nmum:7\n10:30\n    at f (https://x/a.js:3:4)")).toEqual(["/a.js:3"]);
    // Only what looks like a file is kept, even in a line that is shaped like a frame.
    expect(scrubStack("    at f (mum:7:1)\n    at g (secret plan:3:4)\n    at h (https://x/b.ts:9:1)")).toEqual(["/b.ts:9"]);
    expect(scrubStack("Error: hello\n10:30")).toEqual([]);
    expect(scrubStack("Error: mum:7")).toEqual([]);
  });

  it("does not take a frame from a message that is itself written like one", () => {
    expect(scrubStack("Error: write me@home.js:3\n    at f (https://x/a.js:1:2)")).toEqual(["/a.js:1"]);
    // A multi-line message is cut from the front of the stack before it is read.
    const error = new Error("one\n    at fake (https://x/hello-world.js:5:5)");
    error.stack = "Error: one\n    at fake (https://x/hello-world.js:5:5)\n    at real (https://x/real.js:2:2)";
    expect(reportFromError(error, "/", "1").stack).toEqual(["/real.js:2"]);
  });

  it("still reads Firefox, Safari and bare frames", () => {
    const firefox = "render@https://onbeat.test/_next/static/chunks/x.js:5:6\nsetup/<@https://onbeat.test/_next/static/chunks/y.js:7:8";
    expect(scrubStack(firefox)).toEqual(["/_next/static/chunks/x.js:5", "/_next/static/chunks/y.js:7"]);
    const safari = "@https://onbeat.test/_next/static/chunks/z.js:1:2\nglobal code@https://onbeat.test/_next/static/chunks/w.js:3:4";
    expect(scrubStack(safari)).toEqual(["/_next/static/chunks/z.js:1", "/_next/static/chunks/w.js:3"]);
    expect(scrubStack("https://onbeat.test/_next/static/chunks/v.js:9:9")).toEqual(["/_next/static/chunks/v.js:9"]);
    expect(scrubStack("    at async f (webpack-internal:///(app-pages-browser)/./src/c.tsx:4:5)")).toEqual(["/(app-pages-browser)/./src/c.tsx:4"]);
  });

  it("returns at most 10 frames and nothing for a missing stack", () => {
    const many = Array.from({ length: 30 }, (_, i) => `    at f (https://x.test/a.js:${i + 1}:1)`).join("\n");
    expect(scrubStack(many)).toHaveLength(10);
    expect(scrubStack(undefined)).toEqual([]);
    expect(scrubStack("no frames here")).toEqual([]);
  });
});

describe("scrubName and scrubRoute", () => {
  it("keeps an error name that looks like one, and falls back to Error", () => {
    expect(scrubName("TypeError")).toBe("TypeError");
    expect(scrubName("my name is jo, hello")).toBe("Error");
    expect(scrubName(5 as unknown as string)).toBe("Error");
  });

  it("keeps a page path and nothing else", () => {
    expect(scrubRoute("/")).toBe("/");
    expect(scrubRoute("/some/page?q=hello#frag")).toBe("/some/page");
    expect(scrubRoute("/p/ABC234")).toBe("/p/[code]");
    expect(scrubRoute("https://evil.example/x")).toBe("/");
    expect(scrubRoute("/a%20b/12345")).toBe("/ab/[n]");
  });
});

describe("sanitizeReport", () => {
  it("builds a report from what the app sends and scrubs every field", () => {
    const report = sanitizeReport({
      name: "TypeError",
      message: 'Cannot read "I love you" of 1235850',
      stack: ["/_next/a.js:10", "bad frame with text:3", "mum:7", "10:30", "/_next/b.js:11"],
      route: "/p/ABC234?k=secret",
      appVersion: "0.1.0+abc1234",
    });
    expect(report).toEqual({
      name: "TypeError",
      message: "Cannot read [text] of [n]",
      stack: ["/_next/a.js:10", "/_next/b.js:11"],
      route: "/p/[code]",
      appVersion: "0.1.0+abc1234",
    });
  });

  it("drops fields it does not know, so nothing else can ride along", () => {
    const report = sanitizeReport({ name: "Error", message: "m", stack: [], route: "/", appVersion: "1", transcript: "hello", extra: { a: 1 } });
    expect(Object.keys(report!).sort()).toEqual(["appVersion", "message", "name", "route", "stack"]);
  });

  it("refuses what is not a report", () => {
    for (const bad of [null, "text", 5, [], { message: 5 }, {}]) expect(sanitizeReport(bad)).toBeNull();
  });

  it("falls back for a bad version", () => {
    expect(sanitizeReport({ name: "Error", message: "m", appVersion: "has spaces and text" })!.appVersion).toBe("unknown");
  });

  it("makes one JSON line", () => {
    const line = reportLine(sanitizeReport({ name: "Error", message: "m", stack: ["/a.js:1"], route: "/", appVersion: "1" })!);
    expect(line).not.toContain("\n");
    expect(JSON.parse(line)).toEqual({ name: "Error", message: "m", stack: ["/a.js:1"], route: "/", appVersion: "1" });
  });
});

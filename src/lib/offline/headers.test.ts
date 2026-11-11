// @vitest-environment node
import { describe, expect, it } from "vitest";
import nextConfig from "../../../next.config";

type Rule = { source: string; headers: { key: string; value: string }[] };

describe("response headers", () => {
  it("serves the worker with Cache-Control: no-cache, so a new version is found on the next visit", async () => {
    const rules = (await nextConfig.headers!()) as Rule[];
    const worker = rules.find((r) => r.source === "/sw.js");
    expect(worker?.headers).toContainEqual({ key: "Cache-Control", value: "no-cache" });
  });

  it("keeps cross-origin isolation on every page and file, the worker included", async () => {
    const rules = (await nextConfig.headers!()) as Rule[];
    const all = rules.find((r) => r.source === "/(.*)");
    expect(all?.headers).toContainEqual({ key: "Cross-Origin-Opener-Policy", value: "same-origin" });
    expect(all?.headers).toContainEqual({ key: "Cross-Origin-Embedder-Policy", value: "credentialless" });
  });

  it("sends the security headers on every response, with a policy that frames nothing", async () => {
    const rules = (await nextConfig.headers!()) as Rule[];
    const all = rules.find((r) => r.source === "/(.*)")!;
    const value = (key: string) => all.headers.find((h) => h.key === key)?.value;
    expect(value("Content-Security-Policy")).toMatch(/frame-ancestors 'none'/);
    expect(value("X-Content-Type-Options")).toBe("nosniff");
    expect(value("X-Frame-Options")).toBe("DENY");
    expect(value("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(value("Permissions-Policy")).toContain("microphone=(self)");
  });
});

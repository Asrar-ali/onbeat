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
});

// @vitest-environment node
import { readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { unstable_doesMiddlewareMatch as matches } from "next/experimental/testing/server";
import { describe, expect, it } from "vitest";
import { config } from "../../proxy";
import { MINUTE_LIMITS, quotaRoute } from "./quota";

const apiDir = fileURLToPath(new URL("../../app/api/", import.meta.url));
const routes = readdirSync(apiDir).filter((name) => existsSync(`${apiDir}${name}/route.ts`));

/**
 * The guard lives in the proxy, not in the routes, so a route the proxy doesn't match, or the quotas
 * don't know, would be open. Adding a route fails here until it is covered.
 */
describe("every API route is behind the guard", () => {
  it("finds the routes", () => {
    expect(routes.sort()).toEqual(["access", "agent", "assist", "document", "feedback", "health", "keywords", "learn", "notes-from-document", "partner", "report", "speak", "suggest", "transcribe", "voices", "warm"]);
  });

  for (const name of routes) {
    it(`/api/${name}: the proxy runs on it, and it has a quota and a per-minute limit`, () => {
      expect(matches({ config, url: `/api/${name}` })).toBe(true);
      const route = quotaRoute(new URL(`http://localhost/api/${name}`));
      expect(route, "quotaRoute").not.toBeNull();
      expect(MINUTE_LIMITS[route!], "MINUTE_LIMITS").toBeGreaterThan(0);
    });
  }

  it("covers the other person's phone in the partner view too: matched, limited per room", () => {
    expect(matches({ config, url: "/api/partner/ABC234" })).toBe(true);
    expect(MINUTE_LIMITS[quotaRoute(new URL("http://localhost/api/partner/ABC234"))!]).toBe(60);
  });

  it("covers the voice wake-up too", () => {
    expect(MINUTE_LIMITS[quotaRoute(new URL("http://localhost/api/speak?warm=1"))!]).toBeGreaterThan(0);
  });
});

// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { proxy } from "./proxy";
import { createSession, SESSION_COOKIE } from "./lib/server/session";

const CODE = "Blue-Heron-42";
let ip = 0;

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "test-secret-of-at-least-thirty-two-characters");
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("ACCESS_CODE", CODE);
});
afterEach(() => vi.unstubAllEnvs());

function page(path = "/", cookie?: string) {
  const headers: Record<string, string> = { host: "onbeat.test", "x-forwarded-for": `10.5.0.${++ip}`, accept: "text/html", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", "sec-fetch-site": "none" };
  if (cookie) headers.cookie = cookie;
  return new NextRequest(`https://onbeat.test${path}`, { headers });
}
const cookies = (res: Response) => res.headers.getSetCookie();

describe("proxy with ACCESS_CODE set", () => {
  it("loads the page but issues no session, and raises the card cookie", async () => {
    const res = await proxy(page());
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(cookies(res).some((c) => c.startsWith("onbeat_s="))).toBe(false);
    const gate = cookies(res).find((c) => c.startsWith("onbeat_gate="))!;
    expect(gate).toMatch(/^onbeat_gate=1;/);
    expect(gate).not.toMatch(/HttpOnly/);
    expect(gate).not.toContain(CODE);
  });

  it("does not hand a session to a visitor holding an old one that never entered the code", async () => {
    const res = await proxy(page("/", `${SESSION_COOKIE}=${createSession(Date.now() - 4 * 86_400_000).token}`));
    expect(cookies(res).some((c) => c.startsWith("onbeat_s="))).toBe(false);
    expect(cookies(res).some((c) => c.startsWith("onbeat_gate=1"))).toBe(true);
  });

  it("leaves a visitor who entered the code alone, renews their cookie, and clears a stale card cookie", async () => {
    const fresh = `${SESSION_COOKIE}=${createSession(undefined, undefined, CODE).token}`;
    expect(cookies(await proxy(page("/", fresh)))).toEqual([]);
    const old = `${SESSION_COOKIE}=${createSession(Date.now() - 4 * 86_400_000, undefined, CODE).token}; onbeat_gate=1`;
    const res = cookies(await proxy(page("/", old)));
    expect(res.some((c) => c.startsWith("onbeat_s="))).toBe(true);
    expect(res.some((c) => /^onbeat_gate=;.*Max-Age=0/.test(c))).toBe(true);
  });

  it("serves the partner page with no cookies at all", async () => {
    expect(cookies(await proxy(page("/p/ABC234")))).toEqual([]);
  });
});

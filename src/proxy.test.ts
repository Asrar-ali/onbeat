// @vitest-environment node
import { unstable_doesMiddlewareMatch as matches } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { config, proxy } from "./proxy";
import { createSession, SESSION_COOKIE, verifySession } from "./lib/server/session";

const DAY = 86_400_000;

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "test-secret-of-at-least-thirty-two-characters");
  vi.stubEnv("NODE_ENV", "test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

let ip = 0;
const nextIp = () => `10.1.0.${++ip}`;

function page(opts: { path?: string; cookie?: string; mode?: string | null; dest?: string; site?: string; accept?: string; ip?: string } = {}) {
  const headers: Record<string, string> = { host: "onbeat.test", "x-forwarded-for": opts.ip ?? nextIp(), accept: opts.accept ?? "text/html" };
  if (opts.mode !== null) headers["sec-fetch-mode"] = opts.mode ?? "navigate";
  if (opts.dest) headers["sec-fetch-dest"] = opts.dest;
  if (opts.site) headers["sec-fetch-site"] = opts.site;
  if (opts.cookie) headers.cookie = opts.cookie;
  return new NextRequest(`https://onbeat.test${opts.path ?? "/"}`, { headers });
}

function api(opts: { cookie?: string } = {}) {
  const headers: Record<string, string> = { host: "onbeat.test", origin: "https://onbeat.test" };
  if (opts.cookie) headers.cookie = opts.cookie;
  return new NextRequest("https://onbeat.test/api/suggest", { method: "POST", headers });
}

const setCookie = (res: Response) => res.headers.get("set-cookie");
const passed = (res: Response) => res.headers.get("x-middleware-next") === "1";

describe("proxy: page navigations", () => {
  it("does not issue a cookie to a cross-site fetch that only looks like a page (no-cors, Accept text/html, no destination)", async () => {
    for (const dest of [undefined, "empty"]) {
      const res = await proxy(page({ site: "cross-site", mode: "no-cors", dest }));
      expect(passed(res)).toBe(true);
      expect(setCookie(res), String(dest)).toBeNull();
    }
  });

  it("still issues one to a cross-site navigation (a link from another site) and to this site's own fetch of a page", async () => {
    expect(setCookie(await proxy(page({ site: "cross-site", dest: "document" })))).toMatch(/^onbeat_s=/);
    // The app's own re-mint: a same-origin fetch of "/" with Accept text/html and destination "empty".
    for (const dest of [undefined, "empty"]) expect(setCookie(await proxy(page({ site: "same-origin", mode: "cors", dest })))).toMatch(/^onbeat_s=/);
    expect(setCookie(await proxy(page({ site: "none", dest: "document" })))).toMatch(/^onbeat_s=/);
  });

  it("issues a session cookie to a visitor without one", async () => {
    const res = await proxy(page());
    expect(passed(res)).toBe(true);
    const header = setCookie(res)!;
    expect(header).toMatch(/^onbeat_s=/);
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Strict");
    expect(header).toContain("Path=/");
    expect(header).toContain("Max-Age=604800");
    expect(header).not.toContain("Secure");
    expect(verifySession(header.split(";")[0].slice("onbeat_s=".length))).not.toBeNull();
  });

  it("lets the pages about OnBeat load with no cookie, and gives the visitor a session for the feedback form", async () => {
    for (const path of ["/about", "/privacy", "/terms", "/safety"]) {
      expect(matches({ config, url: path }), path).toBe(true);
      const res = await proxy(page({ path }));
      expect(passed(res), path).toBe(true);
      expect(setCookie(res), path).toMatch(/^onbeat_s=/);
    }
  });

  it("refuses the feedback route without a session", async () => {
    const res = await proxy(new NextRequest("https://onbeat.test/api/feedback", { method: "POST", headers: { host: "onbeat.test", origin: "https://onbeat.test" } }));
    expect(res.status).toBe(401);
  });

  it("marks the cookie Secure in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(setCookie(await proxy(page()))).toContain("Secure");
  });

  it("leaves a visitor with a good cookie alone", async () => {
    const cookie = `${SESSION_COOKIE}=${createSession().token}`;
    const res = await proxy(page({ cookie }));
    expect(passed(res)).toBe(true);
    expect(setCookie(res)).toBeNull();
  });

  it("renews a cookie with under 3.5 days left, keeping the session", async () => {
    const old = createSession(Date.now() - 4 * DAY);
    const res = await proxy(page({ cookie: `${SESSION_COOKIE}=${old.token}` }));
    const renewed = verifySession(setCookie(res)!.split(";")[0].slice("onbeat_s=".length));
    expect(renewed?.id).toBe(old.session.id);
  });

  it("replaces an expired or forged cookie", async () => {
    const expired = createSession(Date.now() - 8 * DAY).token;
    expect(setCookie(await proxy(page({ cookie: `${SESSION_COOKIE}=${expired}` })))).toMatch(/^onbeat_s=/);
    expect(setCookie(await proxy(page({ cookie: `${SESSION_COOKIE}=forged.token` })))).toMatch(/^onbeat_s=/);
  });

  it("does not issue a cookie to requests that are not page navigations", async () => {
    expect(setCookie(await proxy(page({ mode: "no-cors", dest: "script", accept: "*/*" })))).toBeNull();
    expect(setCookie(await proxy(page({ path: "/manifest.webmanifest", mode: "same-origin", dest: "manifest", accept: "*/*" })))).toBeNull();
    expect(setCookie(await proxy(page({ mode: "navigate", dest: "iframe" })))).toBeNull();
    expect(setCookie(await proxy(page({ mode: "cors", accept: "text/x-component" })))).toBeNull();
    // An old browser with no Sec-Fetch headers still asks for HTML.
    expect(setCookie(await proxy(page({ mode: null })))).toMatch(/^onbeat_s=/);
    const post = new NextRequest("https://onbeat.test/", { method: "POST", headers: { "sec-fetch-mode": "navigate", host: "onbeat.test" } });
    expect(setCookie(await proxy(post))).toBeNull();
  });

  it("issues a cookie to a page the service worker forwards (fetch(event.request): Sec-Fetch-Dest empty)", async () => {
    expect(setCookie(await proxy(page({ mode: "same-origin", dest: "empty" })))).toMatch(/^onbeat_s=/);
  });

  it("caps new sessions at 30 per IP per hour, but still serves the page", async () => {
    const address = nextIp();
    for (let i = 0; i < 30; i++) expect(setCookie(await proxy(page({ ip: address })))).toMatch(/^onbeat_s=/);
    const res = await proxy(page({ ip: address }));
    expect(passed(res)).toBe(true);
    expect(setCookie(res)).toBeNull();
    // Another address is unaffected; renewing a live session never counts.
    expect(setCookie(await proxy(page()))).toMatch(/^onbeat_s=/);
    const old = createSession(Date.now() - 4 * DAY).token;
    expect(setCookie(await proxy(page({ ip: address, cookie: `${SESSION_COOKIE}=${old}` })))).toMatch(/^onbeat_s=/);
  });

  it("issues nothing in production when no secret is set", async () => {
    vi.stubEnv("SESSION_SECRET", "");
    vi.stubEnv("NODE_ENV", "production");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await proxy(page());
    expect(passed(res)).toBe(true);
    expect(setCookie(res)).toBeNull();
  });
});

describe("proxy: API requests", () => {
  it("answers 401 with JSON when the cookie is missing", async () => {
    const res = await proxy(api());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "session" });
  });

  it("passes a request with a good cookie on to the route", async () => {
    const res = await proxy(api({ cookie: `${SESSION_COOKIE}=${createSession().token}` }));
    expect(passed(res)).toBe(true);
    expect(setCookie(res)).toBeNull();
  });

  it("sends the renewed cookie along with the route's answer", async () => {
    const old = createSession(Date.now() - 4 * DAY);
    const res = await proxy(api({ cookie: `${SESSION_COOKIE}=${old.token}` }));
    expect(passed(res)).toBe(true);
    expect(verifySession(setCookie(res)!.split(";")[0].slice("onbeat_s=".length))?.id).toBe(old.session.id);
  });
});

describe("proxy matcher", () => {
  it("covers pages and the API, and skips the build's static files and the worker", () => {
    const hit = (url: string) => matches({ config, url });
    expect(hit("/")).toBe(true);
    expect(hit("/api/suggest")).toBe(true);
    expect(hit("/api/speak")).toBe(true);
    expect(hit("/_next/static/chunks/main.js")).toBe(false);
    expect(hit("/favicon.ico")).toBe(false);
    expect(hit("/sw.js")).toBe(false);
  });
});

describe("proxy: the partner view", () => {
  it("serves the other person's page without handing out a session cookie", async () => {
    const res = await proxy(page({ path: "/p/ABC234?k=secret", site: "none", dest: "document" }));
    expect(passed(res)).toBe(true);
    expect(setCookie(res)).toBeNull();
    // The app's own page still gets one.
    expect(setCookie(await proxy(page({ site: "none", dest: "document" })))).toMatch(/^onbeat_s=/);
  });

  it("passes the other person's phone to its route with no cookie, from this site", async () => {
    const headers = { host: "onbeat.test", "sec-fetch-site": "same-origin" };
    const res = await proxy(new NextRequest("https://onbeat.test/api/partner/ABC234?k=secret", { headers }));
    expect(passed(res)).toBe(true);
    const foreign = await proxy(new NextRequest("https://onbeat.test/api/partner/ABC234?k=secret", { headers: { host: "onbeat.test", "sec-fetch-site": "cross-site" } }));
    expect(foreign.status).toBe(403);
  });

  it("passes the public health page with no cookie and no Origin, and asks /api/report for a cookie", async () => {
    const health = await proxy(new NextRequest("https://onbeat.test/api/health", { headers: { host: "onbeat.test", "x-forwarded-for": "198.51.100.77" } }));
    expect(passed(health)).toBe(true);
    const report = await proxy(new NextRequest("https://onbeat.test/api/report", { method: "POST", headers: { host: "onbeat.test", origin: "https://onbeat.test" } }));
    expect(report.status).toBe(401);
  });

  it("still asks the person's own endpoint for a cookie", async () => {
    const res = await proxy(new NextRequest("https://onbeat.test/api/partner", { method: "POST", headers: { host: "onbeat.test", origin: "https://onbeat.test" } }));
    expect(res.status).toBe(401);
  });
});

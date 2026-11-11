// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasAccess, readSessionCookie, verifySession } from "@/lib/server/session";

const CODE = "Blue-Heron-42";
let ip = 0;
function post(body: unknown, headers: Record<string, string> = {}, address = `10.9.0.${++ip}`) {
  return new Request("http://localhost/api/access", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { "content-type": "application/json", host: "localhost", origin: "http://localhost", "x-forwarded-for": address, ...headers },
  });
}
const setCookies = (res: Response) => res.headers.getSetCookie();
const sessionFrom = (res: Response) => {
  const cookie = setCookies(res).find((c) => c.startsWith("onbeat_s="));
  return cookie ? verifySession(readSessionCookie(cookie.split(";")[0])) : null;
};

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "test-secret-of-at-least-thirty-two-characters");
  vi.stubEnv("ACCESS_CODE", CODE);
  vi.stubEnv("NODE_ENV", "test");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/access", () => {
  it("with the right code sets a signed session that entered it, and clears the card cookie", async () => {
    const { POST } = await import("./route");
    const res = await POST(post({ code: CODE }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("cache-control")).toBe("no-store");
    const cookie = setCookies(res).find((c) => c.startsWith("onbeat_s="))!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(hasAccess(sessionFrom(res)!)).toBe(true);
    expect(setCookies(res).some((c) => c.startsWith("onbeat_gate=") && /Max-Age=0/.test(c))).toBe(true);
    expect(cookie).not.toContain(CODE);
  });

  it("accepts the code with spaces around it", async () => {
    const { POST } = await import("./route");
    expect((await POST(post({ code: `  ${CODE} ` }))).status).toBe(200);
  });

  it("keeps the session id the visitor already had", async () => {
    const { POST } = await import("./route");
    const { createSession } = await import("@/lib/server/session");
    const { token, session } = createSession();
    const res = await POST(post({ code: CODE }, { cookie: `onbeat_s=${token}` }));
    expect(sessionFrom(res)!.id).toBe(session.id);
  });

  it("answers 401 wrong_code and sets no session for a wrong code", async () => {
    const { POST } = await import("./route");
    const res = await POST(post({ code: "nope" }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "wrong_code" });
    expect(setCookies(res)).toEqual([]);
  });

  it("answers 400 to a body that is not {code: string}, and 413 to a big one", async () => {
    const { POST } = await import("./route");
    for (const bad of ["not json", { code: 5 }, {}, [], { code: CODE, extra: 1 }]) expect((await POST(post(bad))).status, JSON.stringify(bad)).toBe(400);
    expect((await POST(post({ code: "x".repeat(5000) }))).status).toBe(413);
  });

  it("refuses another site's request", async () => {
    const { POST } = await import("./route");
    expect((await POST(post({ code: CODE }, { origin: "https://evil.example" }))).status).toBe(403);
  });

  it("is not there when no ACCESS_CODE is set", async () => {
    vi.stubEnv("ACCESS_CODE", "");
    const { POST } = await import("./route");
    const res = await POST(post({ code: "" }));
    expect(res.status).toBe(404);
    expect(setCookies(res)).toEqual([]);
  });

  it("allows 10 tries per address in 10 minutes, wrong or right, then 429", async () => {
    const { POST } = await import("./route");
    const address = "10.77.0.1";
    for (let i = 0; i < 10; i++) expect((await POST(post({ code: "wrong" }, {}, address))).status).toBe(401);
    const res = await POST(post({ code: CODE }, {}, address));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "rate_limited" });
    expect(setCookies(res)).toEqual([]);
    // Another address is unaffected.
    expect((await POST(post({ code: CODE }, {}, "10.77.0.2"))).status).toBe(200);
  });

  it("never writes the code (right or wrong) to a log", async () => {
    const spies = (["log", "info", "debug", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const { POST } = await import("./route");
    await POST(post({ code: CODE }));
    await POST(post({ code: "secret-wrong-guess" }));
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toMatch(/Blue-Heron|secret-wrong-guess/);
  });
});

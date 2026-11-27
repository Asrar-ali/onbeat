// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasAccess, readSessionCookie, verifySession } from "@/lib/server/session";

let ip = 0;
function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/access", {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json", host: "localhost", origin: "http://localhost", "x-forwarded-for": `10.8.0.${++ip}`, ...headers },
  });
}
const sessionFrom = (res: Response) => {
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith("onbeat_s="));
  return cookie ? verifySession(readSessionCookie(cookie.split(";")[0])) : null;
};

beforeEach(() => {
  vi.stubEnv("SESSION_SECRET", "test-secret-of-at-least-thirty-two-characters");
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("ACCESS_CODE", "");
  vi.stubEnv("ACCESS_CODES", "p01:blue-river-42,p02:green-hill-77");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/access with ACCESS_CODES", () => {
  it("a personal code opens a session carrying its label, whatever the case or spaces", async () => {
    const { POST } = await import("./route");
    const res = await POST(post({ code: "  Blue-River-42 " }));
    expect(res.status).toBe(200);
    const session = sessionFrom(res)!;
    expect(session.label).toBe("p01");
    expect(hasAccess(session)).toBe(true);
    expect(res.headers.getSetCookie().join(";")).not.toMatch(/blue-river/i);
    expect(sessionFrom(await POST(post({ code: "green-hill-77" })))!.label).toBe("p02");
  });

  it("a wrong code gets 401 wrong_code and no cookie", async () => {
    const { POST } = await import("./route");
    const res = await POST(post({ code: "blue-river-43" }));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "wrong_code" });
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("the shared code still works beside personal ones, and carries no label", async () => {
    vi.stubEnv("ACCESS_CODE", "Shared-Code-9");
    const { POST } = await import("./route");
    const session = sessionFrom(await POST(post({ code: "Shared-Code-9" })))!;
    expect(session.label).toBeUndefined();
    expect(hasAccess(session)).toBe(true);
  });

  it("removing one person's code ends only their sessions", async () => {
    const { POST } = await import("./route");
    const one = sessionFrom(await POST(post({ code: "blue-river-42" })))!;
    const two = sessionFrom(await POST(post({ code: "green-hill-77" })))!;
    vi.stubEnv("ACCESS_CODES", "p02:green-hill-77");
    expect(hasAccess(one)).toBe(false);
    expect(hasAccess(two)).toBe(true);
    vi.stubEnv("ACCESS_CODES", "p01:blue-river-42,p02:changed-code-99");
    expect(hasAccess(one)).toBe(true);
    expect(hasAccess(two)).toBe(false);
  });

  it("keeps the 10-tries limit and logs no code", async () => {
    const spies = (["log", "info", "debug", "warn", "error"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    const { POST } = await import("./route");
    const headers = { "x-forwarded-for": "10.99.0.1" };
    for (let i = 0; i < 10; i++) expect((await POST(post({ code: "wrong-guess-zz" }, headers))).status).toBe(401);
    expect((await POST(post({ code: "blue-river-42" }, headers))).status).toBe(429);
    await POST(post({ code: "green-hill-77" }));
    for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toMatch(/blue-river|green-hill|wrong-guess/);
  });

  it("is there with only ACCESS_CODES set, and gone with neither", async () => {
    const { POST } = await import("./route");
    expect((await POST(post({ code: "blue-river-42" }))).status).toBe(200);
    vi.stubEnv("ACCESS_CODES", "");
    expect((await POST(post({ code: "blue-river-42" }))).status).toBe(404);
  });
});

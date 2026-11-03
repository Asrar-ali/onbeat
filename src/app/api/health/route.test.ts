// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let GET: () => Promise<Response>;

const SECRETS = ["gsk_SUPERSECRETKEY123", "sk-ant-SECRET", "cf-token-SECRET", "this-session-secret-is-at-least-32-chars", "sk-openai-SECRET", "gateway-SECRET"];

beforeEach(async () => {
  vi.resetModules();
  for (const key of ["GROQ_API_KEY", "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY", "AI_GATEWAY_API_KEY", "LOCAL_LLM_URL", "LOCAL_LLM_MODEL"]) vi.stubEnv(key, "");
  vi.stubEnv("SESSION_SECRET", SECRETS[3]);
  vi.stubEnv("LOCAL_LLM_URL", "http://127.0.0.1:11434/v1");
  vi.stubEnv("LOCAL_LLM_MODEL", "qwen2.5:7b");
  ({ GET } = await import("./route"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("/api/health", () => {
  it("answers ok with the version and one entry per provider: id, configured, cooling", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(typeof body.version).toBe("string");
    expect(body.providers.map((p: { id: string }) => p.id)).toEqual(["local", "groq", "cloudflare", "anthropic", "openai", "google", "gateway"]);
    for (const p of body.providers) expect(Object.keys(p).sort()).toEqual(["configured", "cooling", "id"]);
    expect(body.providers.find((p: { id: string }) => p.id === "local")).toEqual({ id: "local", configured: true, cooling: false });
    expect(body.providers.find((p: { id: string }) => p.id === "groq")).toEqual({ id: "groq", configured: false, cooling: false });
    expect(Object.keys(body).sort()).toEqual(["ok", "providers", "version"]);
  });

  it("shows no keys, URLs, or model names, whatever is configured", async () => {
    vi.stubEnv("GROQ_API_KEY", SECRETS[0]);
    vi.stubEnv("ANTHROPIC_API_KEY", SECRETS[1]);
    vi.stubEnv("CLOUDFLARE_API_TOKEN", SECRETS[2]);
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "acct-123456");
    vi.stubEnv("OPENAI_API_KEY", SECRETS[4]);
    vi.stubEnv("AI_GATEWAY_API_KEY", SECRETS[5]);
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://redis-secret.upstash.io");
    vi.stubEnv("SENTRY_DSN", "https://publickey@o123.ingest.sentry.io/456");
    const res = await GET();
    const text = await res.text();
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    for (const word of ["http", "127.0.0.1", "qwen", "claude", "gpt", "gemini", "llama", "acct-123456", "upstash", "sentry", "publickey"]) expect(text.toLowerCase(), word).not.toContain(word);
    const body = JSON.parse(text);
    expect(body.providers.filter((p: { configured: boolean }) => p.configured).map((p: { id: string }) => p.id)).toEqual(["local", "groq", "cloudflare", "anthropic", "openai", "gateway"]);
  });

  it("makes no model call and no network call", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await GET();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a provider as cooling while a route's cooldown holds it", async () => {
    vi.stubEnv("GROQ_API_KEY", SECRETS[0]);
    // Cooldowns are the routes' own, shared through the providers module.
    (await import("@/lib/server/providers")).createCooldown().block("groq", 60_000);
    const body = await (await GET()).json();
    expect(body.providers.find((p: { id: string }) => p.id === "groq")).toEqual({ id: "groq", configured: true, cooling: true });
    expect(body.providers.find((p: { id: string }) => p.id === "local").cooling).toBe(false);
    // Another provider is still usable, so the app is.
    expect(body.ok).toBe(true);
  });

  it("is not ok (503) when no provider is set up, when every set-up provider is cooling, or when sessions can't be signed", async () => {
    vi.stubEnv("LOCAL_LLM_URL", "");
    vi.resetModules();
    const none = await (await import("./route")).GET();
    expect(none.status).toBe(503);
    expect((await none.json()).ok).toBe(false);

    vi.stubEnv("LOCAL_LLM_URL", "http://127.0.0.1:11434/v1");
    vi.resetModules();
    (await import("@/lib/server/providers")).createCooldown().block("local", 60_000);
    const cooling = await (await import("./route")).GET();
    expect(cooling.status).toBe(503);
    expect((await cooling.json()).providers[0]).toEqual({ id: "local", configured: true, cooling: true });

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SESSION_SECRET", "");
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.resetModules();
    const noSecret = await (await import("./route")).GET();
    expect(noSecret.status).toBe(503);
  });
});

// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const streamCompletion = vi.fn();
vi.mock("@/lib/server/providers", async (orig) => ({ ...(await orig<typeof import("@/lib/server/providers")>()), streamCompletion }));

async function* chunks(...parts: string[]) {
  for (const p of parts) yield p;
}

const answer = (...sentences: string[]) => ({ provider: "groq", deltas: chunks(JSON.stringify({ sentences })) });

let ipCount = 0;
function post(body: unknown, headers: Record<string, string> = {}) {
  return new Request("http://localhost/api/keywords", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { host: "localhost", origin: "http://localhost", "x-forwarded-for": `10.1.0.${++ipCount}`, ...headers },
  });
}

const base = { keywords: ["left arm", "hurts", "night"], notes: [], mode: "full" as const };

describe("POST /api/keywords", () => {
  beforeEach(() => {
    streamCompletion.mockReset();
    vi.stubEnv("GROQ_API_KEY", "test-groq");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "test-cloudflare");
    vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "acc");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("returns sentences that keep to the person's words", async () => {
    streamCompletion.mockResolvedValue(answer("My left arm hurts at night.", "At night my left arm hurts.", "Night is when my left arm hurts."));
    const { POST } = await import("./route");
    const res = await POST(post(base));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({
      sentences: ["My left arm hurts at night.", "At night my left arm hurts.", "Night is when my left arm hurts."],
    });
  });

  it("drops sentences the meaning guard refuses, and repeats", async () => {
    streamCompletion.mockResolvedValue(
      answer(
        "My left arm doesn't hurt at night.",
        "I take 10 mg for my left arm.",
        "Dr. Smith said my arm hurts.",
        "My knee hurts at night.",
        "My left arm hurts since Tuesday.",
        "My left arm hurts at night.",
        "my left arm hurts at night",
      ),
    );
    const { POST } = await import("./route");
    expect((await (await POST(post(base))).json()).sentences).toEqual(["My left arm hurts at night."]);
  });

  it("offers the keywords joined as one line, not an error, when nothing passes", async () => {
    streamCompletion.mockResolvedValue(answer("My left arm doesn't hurt."));
    const { POST } = await import("./route");
    const res = await POST(post(base));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sentences: ["Left arm. Hurts. Night."] });
  });

  it("drops a sentence that leaves out any picked word, even a harmless one (Raj)", async () => {
    streamCompletion.mockResolvedValue(answer("My arm hurts at night.", "My left arm hurt at night.", "My left arm hurts at Night.", "My left arm hurts in the morning."));
    const { POST } = await import("./route");
    expect((await (await POST(post(base))).json()).sentences).toEqual(["My left arm hurts at Night."]);
  });

  it("joins the keywords as typed when no sentence has them all, and adds no word", async () => {
    streamCompletion.mockResolvedValue(answer("I have a stiff arm at night.", "Not pain at night."));
    const { POST } = await import("./route");
    const res = await POST(post({ ...base, keywords: ["night", "stiff", "not pain"] }));
    expect((await res.json()).sentences).toEqual(["Night. Stiff. Not pain."]);
  });

  it("shows no more sentences than the capacity mode allows, each within its word limit", async () => {
    const four = ["My left arm hurts at night.", "At night my left arm hurts.", "My left arm hurts a lot at night.", "Left arm hurts at night."];
    streamCompletion.mockResolvedValue(answer(...four));
    const { POST } = await import("./route");
    expect((await (await POST(post({ ...base, mode: "full" }))).json()).sentences).toHaveLength(3);
    streamCompletion.mockResolvedValue(answer(...four));
    expect((await (await POST(post({ ...base, mode: "minimal" }))).json()).sentences).toHaveLength(2);
    // Minimal allows 8 words.
    streamCompletion.mockResolvedValue(answer("My left arm hurts so much at night when I try to sleep.", "My left arm hurts at night."));
    expect((await (await POST(post({ ...base, mode: "minimal" }))).json()).sentences).toEqual(["My left arm hurts at night."]);
  });

  it("reads one sentence per line when the model does not answer in JSON", async () => {
    streamCompletion.mockResolvedValue({ provider: "groq", deltas: chunks("1. My left arm hurts at night.\n", "2. At night my left arm hurts.\n") });
    const { POST } = await import("./route");
    expect((await (await POST(post(base))).json()).sentences).toEqual(["My left arm hurts at night.", "At night my left arm hurts."]);
  });

  it("gives the model the words and the last thing the other person said, and a short answer budget", async () => {
    streamCompletion.mockResolvedValue(answer("My left arm hurts at night."));
    const { POST } = await import("./route");
    await POST(post({ ...base, lastPartnerLine: "Where does it hurt?", notes: [{ id: "n1", text: "I have a sister named Rita." }] }));
    const prompt = streamCompletion.mock.calls[0][0].at(-1).content as string;
    expect(prompt).toContain("- left arm");
    expect(prompt).toContain("Where does it hurt?");
    expect(prompt).toContain("Rita");
    expect(streamCompletion.mock.calls[0][1]).toMatchObject({ maxTokens: 300 });
  });

  it("refuses bad requests", async () => {
    const { POST } = await import("./route");
    const status = async (body: unknown) => (await POST(post(body))).status;
    expect(await status({ ...base, keywords: [] })).toBe(400);
    expect(await status({ ...base, keywords: ["a", "b", "c", "d", "e"] })).toBe(400);
    expect(await status({ ...base, keywords: ["x".repeat(31)] })).toBe(400);
    expect(await status({ ...base, keywords: ["   "] })).toBe(400);
    expect(await status({ ...base, mode: "huge" })).toBe(400);
    expect(await status("not json")).toBe(400);
    expect(await status({ ...base, lastPartnerLine: "x".repeat(9_000) })).toBe(413);
    expect(streamCompletion).not.toHaveBeenCalled();
  });

  it("refuses other sites", async () => {
    const { POST } = await import("./route");
    expect((await POST(post(base, { origin: "https://evil.example" }))).status).toBe(403);
    expect(streamCompletion).not.toHaveBeenCalled();
  });

  it("limits each address to 30 requests a minute", async () => {
    streamCompletion.mockImplementation(async () => answer("My left arm hurts."));
    const { POST } = await import("./route");
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await POST(post(base, { "x-forwarded-for": "10.7.7.7" }))).status);
    expect(statuses.slice(0, 30).every((s) => s === 200)).toBe(true);
    expect(statuses[30]).toBe(429);
  });

  it("says when the AI is unavailable", async () => {
    const { AllProvidersFailedError } = await import("@/lib/server/providers");
    streamCompletion.mockRejectedValue(new AllProvidersFailedError("down"));
    const { POST } = await import("./route");
    const res = await POST(post(base));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable", reason: "busy" });
  });
});

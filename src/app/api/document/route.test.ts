// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const generateText = vi.fn();
vi.mock("ai", async (orig) => ({ ...(await orig<typeof import("ai")>()), generateText }));

let ipCount = 0;
function post(file: File | null, extra: Record<string, string> = {}, headers: Record<string, string> = {}) {
  const form = new FormData();
  if (file) form.append("file", file);
  for (const [k, v] of Object.entries(extra)) form.append(k, v);
  return new Request("http://localhost/api/document", {
    method: "POST",
    body: form,
    headers: { host: "localhost", origin: "http://localhost", "x-forwarded-for": `10.1.0.${++ipCount}`, ...headers },
  });
}

const NO_VISION = "I can read typed documents. Photos need a vision model.";

describe("POST /api/document", () => {
  beforeEach(() => {
    generateText.mockReset();
    // Only a text model is set up unless a test adds a vision one.
    vi.stubEnv("LOCAL_LLM_URL", "http://127.0.0.1:11434/v1");
    vi.stubEnv("LOCAL_LLM_VISION_MODEL", "");
    for (const k of ["GROQ_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY", "AI_GATEWAY_API_KEY", "CLOUDFLARE_API_TOKEN"]) vi.stubEnv(k, "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("reads a typed document without any model", async () => {
    const { POST } = await import("./route");
    const res = await POST(post(new File(["Dear Maya,\nYour visit is on May 3.\n"], "letter.txt")));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "Dear Maya,\nYour visit is on May 3.", truncated: false, via: "text" });
    expect(generateText).not.toHaveBeenCalled();
  });

  it("answers 413 with a plain message for an upload of 4 MB and one byte, and 11 MB", async () => {
    const { POST } = await import("./route");
    expect((await POST(post(new File([new Uint8Array(11 * 1024 * 1024)], "huge.pdf")))).status).toBe(413);
    const res = await POST(post(new File([new Uint8Array(4 * 1024 * 1024 + 1)], "big.pdf")));
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "too_large", message: "That file is too big. Try a photo or a smaller file, up to 4 MB." });
  });

  it("takes a file of exactly 4 MB, and cuts a very long text", async () => {
    const { POST } = await import("./route");
    const res = await POST(post(new File(["a".repeat(4 * 1024 * 1024)], "long.txt")));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ truncated: true });
  });

  it("with no vision model, reads typed documents and says photos need one", async () => {
    const { POST } = await import("./route");
    const res = await POST(post(new File([new Uint8Array([137, 80, 78, 71])], "photo.png")));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ error: "no_vision", message: NO_VISION });
    // A scanned PDF (no text layer) is a picture of a page too.
    const pdf = await POST(post(new File(["not really a pdf"], "scan.pdf")));
    expect((await pdf.json()).message).toBe(NO_VISION);
    expect(generateText).not.toHaveBeenCalled();
  });

  it("sends a photo to the vision model and returns its words", async () => {
    vi.stubEnv("LOCAL_LLM_VISION_MODEL", "llava:7b");
    generateText.mockResolvedValue({ text: "Dear Maya,\n\n\nYour visit is on May 3.  \n" });
    const { POST } = await import("./route");
    const res = await POST(post(new File([new Uint8Array([1, 2, 3])], "letter.jpg")));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ text: "Dear Maya,\n\nYour visit is on May 3.", truncated: false, via: "vision" });
    const content = generateText.mock.calls[0][0].messages[0].content;
    expect(content[1]).toMatchObject({ type: "image", mediaType: "image/jpeg" });
  });

  it("keeps a photo off cloud models in private mode", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
    const { POST } = await import("./route");
    const res = await POST(post(new File([new Uint8Array([1])], "letter.png"), { private: "1" }));
    expect(res.status).toBe(422);
    expect(generateText).not.toHaveBeenCalled();
  });

  it("says the service is busy when the vision model fails, without echoing anything", async () => {
    vi.stubEnv("LOCAL_LLM_VISION_MODEL", "llava:7b");
    generateText.mockRejectedValue(new Error("secret words from the letter"));
    const { POST } = await import("./route");
    const res = await POST(post(new File([new Uint8Array([1])], "letter.png")));
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
  });

  it("refuses other sites, other types, empty files and no file", async () => {
    const { POST } = await import("./route");
    expect((await POST(post(new File(["x"], "a.txt"), {}, { origin: "https://evil.example" }))).status).toBe(403);
    expect((await POST(post(new File(["x"], "a.exe")))).status).toBe(415);
    expect((await POST(post(new File(["   "], "a.txt")))).status).toBe(422);
    expect((await POST(post(null))).status).toBe(400);
  });
});

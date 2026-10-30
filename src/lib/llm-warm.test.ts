import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetLanguageModelWarm, warmLanguageModel } from "./llm-warm";

beforeEach(() => resetLanguageModelWarm());

describe("warmLanguageModel", () => {
  it("posts to /api/warm once, with no body", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    warmLanguageModel();
    warmLanguageModel();
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/warm");
    expect(init.method).toBe("POST");
    expect(init.body).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it("ignores a failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect(() => warmLanguageModel()).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
    vi.unstubAllGlobals();
  });
});

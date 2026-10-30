// @vitest-environment node
import { describe, expect, it } from "vitest";
import { memoryUsedTokens } from "./used-tokens";
import { APPROVAL_TTL_MS, canonicalJSON, consumeApproval, signApproval, verifyApproval } from "./approval";

const SECRET = "test-secret-0123456789abcdef";
const NOW = 1_800_000_000_000;
const action = { sessionId: "s1:chat", actionId: "a1", tool: "handoff.share", args: { kind: "sms", to: "555 0100", text: "Running late" } };

describe("canonicalJSON", () => {
  it("writes the same text whatever order the keys are in, and drops undefined", () => {
    expect(canonicalJSON({ b: 1, a: { d: [1, { z: 1, y: 2 }], c: "x" }, u: undefined })).toBe('{"a":{"c":"x","d":[1,{"y":2,"z":1}]},"b":1}');
    expect(canonicalJSON({ a: 1, b: 2 })).toBe(canonicalJSON({ b: 2, a: 1 }));
  });
});

describe("approval tokens", () => {
  it("verifies a token for the exact action it was made for", () => {
    const token = signApproval(action, SECRET, NOW);
    expect(verifyApproval(token, action, SECRET, NOW + 1000)).toEqual({ ok: true, warned: false, expires: NOW + APPROVAL_TTL_MS });
  });

  it("refuses a token when the arguments, tool, action or session changed after signing", () => {
    const token = signApproval(action, SECRET, NOW);
    expect(verifyApproval(token, { ...action, args: { ...action.args, to: "555 0199" } }, SECRET, NOW).ok).toBe(false);
    expect(verifyApproval(token, { ...action, tool: "message.draft" }, SECRET, NOW).ok).toBe(false);
    expect(verifyApproval(token, { ...action, actionId: "a2" }, SECRET, NOW).ok).toBe(false);
    expect(verifyApproval(token, { ...action, sessionId: "s2:chat" }, SECRET, NOW).ok).toBe(false);
  });

  it("refuses a token signed with another secret, a forged warning flag, an expired token and garbage", () => {
    const token = signApproval(action, SECRET, NOW);
    expect(verifyApproval(token, action, "another-secret-0123456789", NOW).ok).toBe(false);
    const [exp, , mac] = token.split(".");
    expect(verifyApproval(`${exp}.1.${mac}`, action, SECRET, NOW).ok).toBe(false);
    expect(verifyApproval(token, action, SECRET, NOW + APPROVAL_TTL_MS + 1).ok).toBe(false);
    for (const bad of ["", "x", "1.0", "a.b.c", `${"9".repeat(40)}.0.${mac}`]) expect(verifyApproval(bad, action, SECRET, NOW).ok).toBe(false);
  });

  it("carries the warning flag the action was shown with", () => {
    const token = signApproval({ ...action, warned: true }, SECRET, NOW);
    expect(verifyApproval(token, action, SECRET, NOW)).toMatchObject({ ok: true, warned: true });
  });

  it("lets each token be used once", async () => {
    const store = memoryUsedTokens(() => NOW);
    const token = signApproval(action, SECRET, NOW);
    expect(await consumeApproval(token, NOW + APPROVAL_TTL_MS, store, NOW)).toBe(true);
    expect(await consumeApproval(token, NOW + APPROVAL_TTL_MS, store, NOW)).toBe(false);
  });
});

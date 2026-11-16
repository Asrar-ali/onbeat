// @vitest-environment node
import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, securityHeaders } from "./security-headers";

const csp = (dev = false) => contentSecurityPolicy({ development: dev });
const directive = (policy: string, name: string) => policy.split("; ").find((d) => d.startsWith(name + " "))?.split(" ").slice(1) ?? [];

describe("security headers", () => {
  it("forbids framing, plugins and foreign form posts", () => {
    expect(directive(csp(), "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(csp(), "object-src")).toEqual(["'none'"]);
    expect(directive(csp(), "base-uri")).toEqual(["'self'"]);
    expect(directive(csp(), "form-action")).toEqual(["'self'"]);
    expect(directive(csp(), "default-src")).toEqual(["'self'"]);
  });

  it("lets the model runtime work without allowing eval in production", () => {
    const script = directive(csp(), "script-src");
    expect(script).toContain("'wasm-unsafe-eval'");
    // The ONNX runtime is served from our own origin (public/ort); no CDN is allowed to run scripts.
    expect(script).not.toContain("jsdelivr");
    expect(script).not.toContain("'unsafe-eval'");
    expect(directive(csp(true), "script-src")).toContain("'unsafe-eval'");
  });

  it("lets the model runtime start its threads from blob scripts, and hot reload connect in development only", () => {
    expect(directive(csp(), "script-src")).toContain("blob:");
    expect(directive(csp(), "connect-src")).not.toContain("ws:");
    expect(directive(csp(true), "connect-src")).toContain("ws:");
  });

  it("connects to its own origin and the model hosts only", () => {
    const connect = directive(csp(), "connect-src");
    expect(connect).toEqual(expect.arrayContaining(["'self'", "https://huggingface.co", "https://*.hf.co"])); 
    expect(connect.join(" ")).not.toContain("jsdelivr");
    expect(connect).not.toContain("*");
    expect(connect).not.toContain("https:");
  });

  it("has no wildcard source and no http:", () => {
    expect(csp()).not.toMatch(/(^|\s)(\*|https?:)(\s|;|$)/);
  });

  it("sends the standard hardening headers", () => {
    const h = Object.fromEntries(securityHeaders({ production: true }).map((x) => [x.key, x.value]));
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Permissions-Policy"]).toMatch(/microphone=\(self\)/);
    expect(h["Permissions-Policy"]).toMatch(/camera=\(\)/);
    expect(h["Permissions-Policy"]).toMatch(/geolocation=\(\)/);
    expect(h["Strict-Transport-Security"]).toMatch(/max-age=\d{7,}/);
  });

  it("sends HSTS only in production", () => {
    expect(securityHeaders({ production: false }).some((h) => h.key === "Strict-Transport-Security")).toBe(false);
  });
});

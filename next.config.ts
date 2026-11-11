import { readFileSync } from "node:fs";
import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security-headers";

// The version the feedback form reports, so a message says which build it is about.
const { version } = JSON.parse(readFileSync("./package.json", "utf8")) as { version: string };

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_APP_VERSION: version },
  // The agent's skills are markdown read from disk at run time (src/harness/skills/index.ts).
  outputFileTracingIncludes: { "/api/agent": ["./src/harness/skills/*.md"] },
  // Cross-origin isolation lets the in-browser models (voice and captions) use several
  // processor threads instead of one. Models download from Hugging Face, which allows it;
  // "credentialless" keeps those downloads working without them sending a CORP header.
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
          ...securityHeaders({ production: process.env.NODE_ENV === "production" }),
        ],
      },
      // The offline worker: the browser must ask for it again on each visit to find a new version.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
};

export default nextConfig;

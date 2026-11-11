/**
 * The security headers every response carries (applied in next.config.ts). One place, so a test can
 * pin the set and DEPLOY.md can say how to widen it.
 *
 * Why a static policy and not a per-request nonce: a nonce needs every page rendered on each request,
 * and OnBeat's pages are prerendered so the offline worker can keep and replay them. A static policy
 * keeps that. The price is 'unsafe-inline' for scripts (Next's own bootstrap scripts and the theme
 * script in layout.tsx are inline); everything that loads from elsewhere is limited to the hosts below.
 */

/** Hosts the in-browser models (voice, captions, memory search) download from. */
const MODEL_HOSTS = ["https://huggingface.co", "https://*.huggingface.co", "https://hf.co", "https://*.hf.co"];
/** transformers.js fetches the ONNX runtime (a .mjs loader and its .wasm) from jsDelivr. */
const RUNTIME_HOSTS = ["https://cdn.jsdelivr.net"];

export interface CspOptions {
  /** Next's development server evaluates strings for error overlays and hot reload. */
  development?: boolean;
}

export function contentSecurityPolicy({ development = false }: CspOptions = {}): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'wasm-unsafe-eval' lets the ONNX runtime compile WebAssembly; it does not allow eval().
    // blob: the ONNX runtime starts its threads from scripts it builds in the page (seen blocked in a live run without it).
    "script-src": ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", "blob:", ...RUNTIME_HOSTS, ...(development ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:"],
    "font-src": ["'self'", "data:"],
    // Spoken clips are decoded from blobs and played through Web Audio.
    "media-src": ["'self'", "blob:", "data:"],
    // Same-origin API and SSE, model downloads, the ONNX runtime's wasm.
    // In development Next's hot reload uses a websocket.
    "connect-src": ["'self'", "blob:", "data:", ...MODEL_HOSTS, ...RUNTIME_HOSTS, ...(development ? ["ws:"] : [])],
    // The model workers are same-origin modules; the runtime may start helper workers from blobs.
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

export function securityHeaders({ production }: { production: boolean }): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy({ development: !production }) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // The microphone is the only sensor in use. Photos of documents come through a file picker, not the camera API.
    { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
    { key: "X-Frame-Options", value: "DENY" },
    ...(production ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
  ];
}

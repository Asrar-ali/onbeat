import { env } from "@huggingface/transformers";

/**
 * Points the ONNX runtime at the copies OnBeat serves itself (public/ort, filled by scripts/copy-ort.mjs),
 * instead of transformers.js's default of jsDelivr. Call before the first pipeline() in a worker.
 * Absolute, because the runtime builds URLs from it inside a worker whose own address is a chunk path.
 */
export function serveRuntimeLocally(origin: string = self.location.origin): void {
  const wasm = env.backends.onnx.wasm;
  if (wasm) wasm.wasmPaths = `${origin}/ort/`;
}

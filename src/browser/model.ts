// BROWSER SUBSET — the in-browser engine's model catalogue and cache probe.
//
// One model, deliberately: the showcase's point is the surface and the swap
// seam, not a model menu. The weights are fetched from the Hugging Face CDN at
// runtime (CORS) and cached by transformers.js in the browser's Cache Storage;
// nothing is bundled and no key is needed.

/** One model the browser engine can run. */
export interface BrowserModel {
  /** The Hugging Face repo id (`org/name`). */
  readonly id: string;
  readonly provider: "browser";
  readonly name: string;
  /** The ONNX quantisation transformers.js asks for (`model_<dtype>.onnx`). */
  readonly dtype: "q4" | "q4f16";
  readonly device: "wasm" | "webgpu";
  /** The measured compressed weight size, for the download button. */
  readonly bytes: number;
  /** The files a complete local copy needs, relative to the repo root. */
  readonly files: readonly string[];
  /** Whether the graph keeps its weights in a sibling `*_data` file. */
  readonly externalData: boolean;
  /** Plain-language note shown in the model panel. */
  readonly note: string;
}

/**
 * SmolLM2 135M Instruct, 4-bit ONNX, CPU/WASM.
 *
 * Why not Gemma 3 270M (the design's first choice): its published ONNX build
 * (`onnx-community/gemma-3-270m-it-ONNX`, q4/q4f16) fails to create an ONNX
 * Runtime session in both the WASM and WebGPU backends — the runtime throws a
 * numeric exception on `GroupQueryAttention` before any inference. Verified
 * 2026-11-18 on onnxruntime-web 1.22 (transformers.js 3.8.1) and 1.31
 * (transformers.js 4.3.2). SmolLM2 is the design's documented fallback and the
 * only model tested end to end here.
 *
 * The 360M SmolLM2 variant crashes the renderer on a 182 MB-class heap in
 * headless Chromium, so the 135M variant is the safe default.
 */
export const BROWSER_MODEL: BrowserModel = {
  id: "HuggingFaceTB/SmolLM2-135M-Instruct",
  provider: "browser",
  name: "SmolLM2 135M Instruct",
  dtype: "q4",
  device: "wasm",
  bytes: 182_100_000,
  files: [
    "config.json",
    "generation_config.json",
    "tokenizer.json",
    "tokenizer_config.json",
    "onnx/model_q4.onnx",
  ],
  externalData: false,
  note: "4-bit ONNX · runs on the CPU through WebAssembly",
};

/** The transformers.js cache name (`env.useBrowserCache`). */
const TRANSFORMERS_CACHE = "transformers-cache";

/**
 * Whether the weights are already in Cache Storage. This is a *probe*, not a
 * download: the app never fetches weights without an explicit click.
 */
export const modelCached = async (model: BrowserModel = BROWSER_MODEL): Promise<boolean> => {
  if (typeof caches === "undefined") return false;
  try {
    if (!(await caches.has(TRANSFORMERS_CACHE))) return false;
    const cache = await caches.open(TRANSFORMERS_CACHE);
    const keys = await cache.keys();
    return model.files.every((file) =>
      keys.some((request) => request.url.includes(`/${file}`)),
    );
  } catch {
    return false;
  }
};

/** Format a byte count the way the panel shows it. */
export const formatBytes = (bytes: number): string => {
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
  if (bytes >= 1_000_000) return `${Math.round(bytes / 1_000_000)} MB`;
  if (bytes >= 1_000) return `${Math.round(bytes / 1_000)} kB`;
  return `${bytes} B`;
};

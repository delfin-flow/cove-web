// The in-browser model worker (BROWSER SUBSET).
//
// Loads one ONNX model through transformers.js and streams generated text back
// token-batch by token-batch. Weights come from the Hugging Face CDN at runtime
// and stay in Cache Storage, so a reload does not download them again. Nothing
// here touches the Office filesystem or the network beyond model files.

import {
  env,
  InterruptableStoppingCriteria,
  pipeline,
  TextStreamer,
  type TextGenerationPipeline,
} from "@huggingface/transformers";

import type { WorkerRequest, WorkerResponse } from "./worker-protocol";

/** The worker global, typed without pulling the `webworker` lib into the app. */
interface WorkerScope {
  postMessage(message: WorkerResponse): void;
  addEventListener(
    type: "message",
    handler: (event: MessageEvent<WorkerRequest>) => void,
  ): void;
}

const scope = self as unknown as WorkerScope;
const post = (message: WorkerResponse): void => scope.postMessage(message);

// No local model files: the PWA is a static bundle with no weights in it.
env.allowLocalModels = false;
env.useBrowserCache = true;

let generator: TextGenerationPipeline | null = null;
let loadedKey = "";
let stopping = new InterruptableStoppingCriteria();

/** Bytes of model files already received, across the current load. */
let received = 0;

/**
 * The transformers.js progress union, declared locally: the package exports the
 * callback type but not the union by name, and naming it keeps the pipeline
 * call's inference small.
 */
type ProgressInfo =
  | { readonly status: "initiate"; readonly name: string; readonly file: string }
  | { readonly status: "download"; readonly name: string; readonly file: string }
  | {
      readonly status: "progress";
      readonly name: string;
      readonly file: string;
      readonly progress: number;
      readonly loaded: number;
      readonly total: number;
    }
  | { readonly status: "done"; readonly name: string; readonly file: string }
  | { readonly status: "ready"; readonly task: string; readonly model: string };

const explainProgress = (info: ProgressInfo, expectedBytes: number, partial: Map<string, number>): void => {
  if (info.status === "download") {
    post({
      type: "progress",
      received,
      total: expectedBytes,
      file: info.file,
      phase: "download",
    });
  } else if (info.status === "progress") {
    partial.set(info.file, info.loaded);
    post({
      type: "progress",
      received: received + info.loaded,
      total: expectedBytes,
      file: info.file,
      phase: "download",
    });
  } else if (info.status === "done") {
    // Count a file once, when it has fully arrived.
    received += partial.get(info.file) ?? 0;
    partial.delete(info.file);
    post({
      type: "progress",
      received,
      total: expectedBytes,
      file: info.file,
      phase: "download",
    });
  } else if (info.status === "ready") {
    post({
      type: "progress",
      received,
      total: expectedBytes,
      file: null,
      phase: "initialise",
    });
  }
};

const load = async (
  model: string,
  dtype: "q4" | "q4f16",
  device: "wasm" | "webgpu",
  expectedBytes: number,
  externalData: boolean,
): Promise<void> => {
  const key = `${model}|${dtype}|${device}`;
  if (generator !== null && loadedKey === key) {
    post({ type: "ready", backend: loadedKey });
    return;
  }

  received = 0;
  /** The last reported size per file, so a completed file is counted once. */
  const partial = new Map<string, number>();
  try {
    // Built into a local first: assigning the awaited generic straight into a
    // union-typed variable makes TypeScript's overload inference explode.
    const built = await pipeline("text-generation", model, {
      dtype,
      device,
      use_external_data_format: externalData,
      progress_callback: (info: ProgressInfo) => explainProgress(info, expectedBytes, partial),
    });
    generator = built;
    loadedKey = key;
    post({ type: "ready", backend: `${device}/${dtype}` });
  } catch (cause) {
    generator = null;
    loadedKey = "";
    post({
      type: "error",
      id: null,
      message: (() => {
        if (cause instanceof Error) return `${cause.name}: ${cause.message}`;
        if (typeof cause === "object" && cause !== null) {
          return `${Object.prototype.toString.call(cause)} ${Object.getOwnPropertyNames(cause).join(",")} ${String(cause)}`;
        }
        return `typeof ${typeof cause} value ${String(cause)}`;
      })(),
    });
  }
};

const generate = async (
  id: string,
  turns: Parameters<TextGenerationPipeline["_call"]>[0],
  maxTokens: number,
): Promise<void> => {
  if (generator === null) {
    post({
      type: "error",
      id,
      message: "the model is not loaded — open the model panel and download it first",
    });
    return;
  }

  const started = Date.now();
  let streamed = "";
  const streamer = new TextStreamer(generator.tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (text: string) => {
      streamed += text;
      post({ type: "delta", id, text });
    },
  });

  stopping = new InterruptableStoppingCriteria();
  try {
    // `stopping_criteria` is accepted by the generator but missing from the
    // pipeline's published option type, hence the cast.
    const options = {
      max_new_tokens: maxTokens,
      do_sample: false,
      streamer,
      stopping_criteria: stopping,
    };
    await generator(turns, options as unknown as Parameters<TextGenerationPipeline["_call"]>[1]);
    post({ type: "done", id, text: streamed, elapsedMs: Date.now() - started });
  } catch (cause) {
    // A stop is a normal outcome; a real failure is reported as one.
    if (stopping.interrupted) {
      post({ type: "done", id, text: streamed, elapsedMs: Date.now() - started });
      return;
    }
    post({
      type: "error",
      id,
      message: cause instanceof Error ? cause.message : String(cause),
    });
  }
};

scope.addEventListener("message", (event) => {
  const message = event.data;
  switch (message.type) {
    case "load":
      void load(
        message.model,
        message.dtype,
        message.device,
        message.expectedBytes,
        message.externalData,
      );
      return;
    case "generate":
      void generate(message.id, [...message.turns], message.maxTokens);
      return;
    case "stop":
      stopping.interrupt();
      return;
  }
});

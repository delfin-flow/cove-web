// The message contract between the page and the in-browser model worker.
//
// Transformers.js runs in a worker so token generation never blocks the shell's
// rendering. The worker owns the pipeline; the page owns the session, the
// transcript and the typed `EngineEvent` stream.

/** One chat turn handed to the model. */
export interface WorkerTurn {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export type WorkerRequest =
  | {
      readonly type: "load";
      readonly model: string;
      readonly dtype: "q4" | "q4f16";
      readonly device: "wasm" | "webgpu";
      readonly expectedBytes: number;
      /** Whether the graph keeps its weights in a sibling `*_data` file. */
      readonly externalData: boolean;
    }
  | {
      readonly type: "generate";
      readonly id: string;
      readonly turns: readonly WorkerTurn[];
      readonly maxTokens: number;
    }
  | { readonly type: "stop" };

export type WorkerResponse =
  | {
      readonly type: "progress";
      /** Bytes received so far across every file, and the expected total. */
      readonly received: number;
      readonly total: number;
      /** The file currently transferring (`null` while the session initialises). */
      readonly file: string | null;
      readonly phase: "download" | "initialise";
    }
  | { readonly type: "ready"; readonly backend: string }
  | { readonly type: "delta"; readonly id: string; readonly text: string }
  | {
      readonly type: "done";
      readonly id: string;
      readonly text: string;
      readonly elapsedMs: number;
    }
  | { readonly type: "error"; readonly id: string | null; readonly message: string };

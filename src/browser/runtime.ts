// BROWSER SUBSET — the page-side owner of the model worker and its state.
//
// The runtime knows three things: whether the worker exists, what the model
// download/initialisation is doing, and which generation is streaming. The
// transport turns that into typed `EngineEvent`s; the model panel renders it.

import { BROWSER_MODEL, modelCached, type BrowserModel } from "./model";
import type { WorkerRequest, WorkerResponse, WorkerTurn } from "./worker-protocol";

export type ModelPhase = "idle" | "downloading" | "initialising" | "ready" | "error";

export interface ModelState {
  readonly phase: ModelPhase;
  /** The file currently transferring, when one is. */
  readonly file: string | null;
  /** Bytes received across all files of this load. */
  readonly received: number;
  /** The expected total, from the model specification. */
  readonly total: number;
  readonly error: string | null;
  /** True once the weights were found in the browser cache at page load. */
  readonly cached: boolean;
}

export interface GenerationResult {
  readonly text: string;
  readonly elapsedMs: number;
}

export type Unsubscribe = () => void;

interface PendingGeneration {
  readonly id: string;
  readonly onDelta: (text: string) => void;
  readonly resolve: (result: GenerationResult) => void;
  readonly reject: (error: Error) => void;
}

const initialState = (): ModelState => ({
  phase: "idle",
  file: null,
  received: 0,
  total: BROWSER_MODEL.bytes,
  error: null,
  cached: false,
});

/**
 * The in-page engine. One instance per page: the worker outlives a chat
 * session, so stopping a session never throws the loaded model away.
 */
export class BrowserRuntime {
  private worker: Worker | null = null;
  private state: ModelState = initialState();
  private modelListeners = new Set<(state: ModelState) => void>();
  private attentionListeners = new Set<() => void>();
  private pendingGeneration: PendingGeneration | null = null;
  private sequence = 0;
  private ready: Promise<void> | null = null;
  private readyResolve: (() => void) | null = null;
  private readyReject: ((error: Error) => void) | null = null;

  /** The model this runtime can run. */
  readonly model: BrowserModel = BROWSER_MODEL;

  /** Probe Cache Storage so the panel can say "downloaded" before a click. */
  async inspectCache(): Promise<boolean> {
    const cached = await modelCached(this.model);
    this.setState({ ...this.state, cached });
    return cached;
  }

  /**
   * "The owner tried to use what is not there yet." The page turns this into a
   * visible nudge on the model control instead of writing instructions into the
   * conversation (owner, 2026-11-18).
   */
  requestModelAttention(): void {
    for (const listener of this.attentionListeners) listener();
  }

  /** Subscribe to those nudges. Returns the unsubscribe function. */
  onModelAttention(listener: () => void): Unsubscribe {
    this.attentionListeners.add(listener);
    return () => this.attentionListeners.delete(listener);
  }

  modelState(): ModelState {
    return this.state;
  }

  onModelState(listener: (state: ModelState) => void): Unsubscribe {
    this.modelListeners.add(listener);
    listener(this.state);
    return () => {
      this.modelListeners.delete(listener);
    };
  }

  /**
   * Download (or load from cache) the model. The only path that fetches
   * weights: nothing in this class or its worker fetches without this call.
   */
  async load(): Promise<void> {
    if (this.state.phase === "ready") return;
    if (this.ready !== null) return this.ready;

    this.ready = new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });
    this.setState({
      ...this.state,
      phase: "downloading",
      received: 0,
      total: this.model.bytes,
      file: null,
      error: null,
    });

    const worker = this.ensureWorker();
    const request: WorkerRequest = {
      type: "load",
      model: this.model.id,
      dtype: this.model.dtype,
      device: this.model.device,
      expectedBytes: this.model.bytes,
      externalData: this.model.externalData,
    };
    worker.postMessage(request);
    return this.ready;
  }

  /** Run one generation, forwarding text deltas as they arrive. */
  generate(
    turns: readonly WorkerTurn[],
    onDelta: (text: string) => void,
    maxTokens = 256,
  ): Promise<GenerationResult> {
    const worker = this.ensureWorker();
    const id = `gen-${++this.sequence}`;
    return new Promise<GenerationResult>((resolve, reject) => {
      this.pendingGeneration = { id, onDelta, resolve, reject };
      const request: WorkerRequest = { type: "generate", id, turns, maxTokens };
      worker.postMessage(request);
    });
  }

  /** Interrupt the running generation; a partial answer is kept. */
  stop(): void {
    this.worker?.postMessage({ type: "stop" } satisfies WorkerRequest);
  }

  private ensureWorker(): Worker {
    if (this.worker !== null) return this.worker;
    const worker = new Worker(new URL("./model-worker.ts", import.meta.url), {
      type: "module",
      name: "cove-browser-model",
    });
    worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
      this.handle(event.data);
    });
    worker.addEventListener("error", (event) => {
      const message = event.message.length > 0 ? event.message : "the model worker failed";
      this.setState({ ...this.state, phase: "error", error: message });
      this.fail(message);
    });
    this.worker = worker;
    return worker;
  }

  private handle(message: WorkerResponse): void {
    switch (message.type) {
      case "progress":
        this.setState({
          ...this.state,
          phase: message.phase === "download" ? "downloading" : "initialising",
          file: message.file,
          received: message.received,
          total: message.total > 0 ? message.total : this.state.total,
        });
        return;
      case "ready":
        this.setState({ ...this.state, phase: "ready", file: null, error: null, cached: true });
        this.readyResolve?.();
        this.ready = null;
        this.readyResolve = null;
        this.readyReject = null;
        return;
      case "delta": {
        const pending = this.pendingGeneration;
        if (pending !== null && pending.id === message.id) pending.onDelta(message.text);
        return;
      }
      case "done": {
        const pending = this.pendingGeneration;
        if (pending === null || pending.id !== message.id) return;
        this.pendingGeneration = null;
        pending.resolve({ text: message.text, elapsedMs: message.elapsedMs });
        return;
      }
      case "error": {
        this.setState({ ...this.state, phase: "error", error: message.message });
        if (message.id === null) {
          this.fail(message.message);
          return;
        }
        const pending = this.pendingGeneration;
        if (pending !== null && pending.id === message.id) {
          this.pendingGeneration = null;
          pending.reject(new Error(message.message));
        }
        return;
      }
    }
  }

  /** Reject the load promise and any generation waiting on it. */
  private fail(message: string): void {
    this.readyReject?.(new Error(message));
    this.ready = null;
    this.readyResolve = null;
    this.readyReject = null;
    const pending = this.pendingGeneration;
    if (pending !== null) {
      this.pendingGeneration = null;
      pending.reject(new Error(message));
    }
  }

  private setState(state: ModelState): void {
    this.state = state;
    for (const listener of this.modelListeners) listener(state);
  }
}

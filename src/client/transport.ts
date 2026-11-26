// The transport seam. A transport carries typed protocol values between the
// client and a `cove-core` instance; nothing above this layer knows whether it
// is Tauri IPC or HTTP.
//
// Two capabilities:
//   - `call`     — one request/response round-trip of a typed `Command`.
//   - `subscribe` — the engine event family (S01); request/response transports
//                   that cannot stream return a typed `unsupported` error.

import type {
  Command,
  ContextItem,
  EngineEvent,
  Output,
  RemoteSpec,
  ToolPolicy,
} from "./protocol";
import type { Result } from "./result";

/**
 * The engine event topic the core can push. There is one stream, carrying the
 * typed [`EngineEvent`] union — stderr and exit are part of the enum, not
 * separate topics.
 */
export type EngineTopic = "event";

export type EngineEventHandler = (event: EngineEvent) => void;

export type Unsubscribe = () => void;

export interface Transport {
  /** Identifies the adapter (diagnostics and adapter-swapping tests). */
  readonly kind: "tauri" | "http" | "fixtures" | "browser";
  /** Send one typed command and parse the typed output. */
  call(officeRoot: string, command: Command): Promise<Result<Output>>;
  /** Subscribe to one engine event topic. */
  subscribe(
    topic: EngineTopic,
    handler: EngineEventHandler,
  ): Promise<Result<Unsubscribe>>;
}

/**
 * The optional engine-session capability. Only a transport that owns a live
 * engine session (Tauri IPC today) implements this; request/response transports
 * are probed with {@link hasEngineSession}.
 */
export interface EngineSessionCapability {
  piStart(spec: {
    readonly cwd?: string | null;
    readonly model?: string | null;
    readonly remote?: RemoteSpec | null;
    readonly toolPolicy?: ToolPolicy | null;
    /** `false` disables the engine's own AGENTS.md/CLAUDE.md discovery. */
    readonly loadContextFiles?: boolean | null;
    /** An explicit session store directory (`$DATA/cove/sessions`). */
    readonly sessionDir?: string | null;
  }): Promise<Result<void>>;
  piSend(record: string): Promise<Result<void>>;
  /**
   * Ask the live session with explicit context. The **core** assembles the
   * message (the one assembly path); the client never builds the prompt.
   */
  piPrompt(
    prompt: string,
    context: readonly ContextItem[],
    includeGlobal?: boolean,
  ): Promise<Result<void>>;
  piStop(): Promise<Result<void>>;
}

export const hasEngineSession = (
  transport: Transport,
): transport is Transport & EngineSessionCapability =>
  typeof (transport as Partial<EngineSessionCapability>).piStart === "function";

/**
 * The optional native-folder-picker capability. The Tauri transport owns a
 * native dialog; a plain browser tab and the fixture transport do not, so the
 * page dialog always keeps a typed path input as the fallback.
 */
export interface FolderPickerCapability {
  pickFolder(start?: string | null): Promise<Result<string | null>>;
}

export const hasFolderPicker = (
  transport: Transport,
): transport is Transport & FolderPickerCapability =>
  typeof (transport as Partial<FolderPickerCapability>).pickFolder === "function";

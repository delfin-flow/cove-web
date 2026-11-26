// The Tauri IPC adapter — the transport used inside the desktop window.
//
// It speaks the shell's one generic IPC entry (`execute(office_root, command)`)
// and Tauri's event bus for the engine stream. No component or view may reach
// `invoke`/`listen`; only this module does.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import type {
  Command,
  ContextItem,
  EngineEvent,
  Output,
  RemoteSpec,
  ToolPolicy,
} from "./protocol";
import { err, ok, type Result } from "./result";
import type {
  EngineEventHandler,
  EngineSessionCapability,
  EngineTopic,
  FolderPickerCapability,
  Transport,
  Unsubscribe,
} from "./transport";

declare global {
  interface Window {
    readonly __TAURI_INTERNALS__?: unknown;
  }
}

/** True when the page runs inside a Tauri window. */
export const isTauri = (): boolean =>
  typeof window !== "undefined" && window.__TAURI_INTERNALS__ !== undefined;

const toMessage = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

/** The event name the shell emits per engine topic. */
const eventName = (topic: EngineTopic): string => `pi:${topic}`;

export const createTauriTransport = (): Transport &
  EngineSessionCapability &
  FolderPickerCapability => ({
  kind: "tauri",

  async call(officeRoot: string, command: Command): Promise<Result<Output>> {
    try {
      const output = await invoke<Output>("execute", { officeRoot, command });
      return ok(output);
    } catch (cause) {
      return err("core", toMessage(cause));
    }
  },

  async subscribe(
    topic: EngineTopic,
    handler: EngineEventHandler,
  ): Promise<Result<Unsubscribe>> {
    try {
      const unlisten = await listen<EngineEvent>(eventName(topic), (event) =>
        handler(event.payload),
      );
      return ok(unlisten);
    } catch (cause) {
      return err("transport", toMessage(cause));
    }
  },

  async piStart(spec: {
    readonly cwd?: string | null;
    readonly model?: string | null;
    readonly remote?: RemoteSpec | null;
    readonly toolPolicy?: ToolPolicy | null;
    readonly loadContextFiles?: boolean | null;
    readonly sessionDir?: string | null;
  }): Promise<Result<void>> {
    try {
      await invoke("pi_start", {
        cwd: spec.cwd ?? null,
        model: spec.model ?? null,
        remote: spec.remote ?? null,
        toolPolicy: spec.toolPolicy ?? null,
        loadContextFiles: spec.loadContextFiles ?? null,
        sessionDir: spec.sessionDir ?? null,
      });
      return ok(undefined);
    } catch (cause) {
      return err("core", toMessage(cause));
    }
  },

  async piSend(record: string): Promise<Result<void>> {
    try {
      await invoke("pi_send", { record });
      return ok(undefined);
    } catch (cause) {
      return err("core", toMessage(cause));
    }
  },

  async piPrompt(
    prompt: string,
    context: readonly ContextItem[],
    includeGlobal = false,
  ): Promise<Result<void>> {
    try {
      await invoke("pi_prompt", { prompt, context, includeGlobal });
      return ok(undefined);
    } catch (cause) {
      return err("core", toMessage(cause));
    }
  },

  async piStop(): Promise<Result<void>> {
    try {
      await invoke("pi_stop");
      return ok(undefined);
    } catch (cause) {
      return err("core", toMessage(cause));
    }
  },

  async pickFolder(start?: string | null): Promise<Result<string | null>> {
    try {
      const picked = await invoke<string | null>("pick_folder", {
        start: start ?? null,
      });
      return ok(picked);
    } catch (cause) {
      return err("core", toMessage(cause));
    }
  },
});

// The client layer's public surface. Import from here — never from an adapter
// directly — so swapping the transport stays a one-line change.

export * from "./result";
export * from "./protocol";
export * from "./transport";
export * from "./client";
export { isTauri, createTauriTransport } from "./tauri";
export { createHttpTransport } from "./http";
export { createFixtureTransport, type FixtureSet } from "./fixtures";

import { createHttpTransport } from "./http";
import { createTauriTransport, isTauri } from "./tauri";
import type { Transport } from "./transport";

/** The default address a `cove headless` server binds to. */
export const COVE_API_DEFAULT = "http://127.0.0.1:8765";

/**
 * Where the HTTP transport points. Resolution order:
 * `?api=<url>` query parameter → `VITE_COVE_API` → {@link COVE_API_DEFAULT}.
 */
export const apiBaseUrl = (): string => {
  if (typeof window !== "undefined") {
    const fromQuery = new URLSearchParams(window.location.search).get("api");
    if (fromQuery !== null && fromQuery.length > 0) return fromQuery;
  }
  const fromEnv = import.meta.env.VITE_COVE_API;
  return fromEnv !== undefined && fromEnv.length > 0 ? fromEnv : COVE_API_DEFAULT;
};

/**
 * A transport the page installs before rendering (the PWA entry). `App` still
 * calls `selectTransport`, so the browser core is a third adapter rather than
 * a second wiring path; the desktop window never sets this.
 */
let pageTransport: Transport | null = null;

export const registerTransport = (transport: Transport): void => {
  pageTransport = transport;
};

/** Pick the adapter for the current host: the page's, Tauri IPC, or HTTP. */
export const selectTransport = (): Transport =>
  pageTransport ?? (isTauri() ? createTauriTransport() : createHttpTransport(apiBaseUrl()));

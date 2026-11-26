/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of a `cove headless` server (HTTP transport). */
  readonly VITE_COVE_API?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

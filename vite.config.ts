/// <reference types="vitest/config" />
// @ts-expect-error - plain-JS dev server plugin (this program carries no Node types)
import { galleryPicks } from "./gallery-plugin.mjs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tauri rewrites these for its own window; the browser build uses the same
// defaults. `base` stays relative so `../web/dist` loads from the Tauri asset
// protocol.
export default defineConfig({
  plugins: [react(), galleryPicks()],
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: true,
    // `cove headless` serves the protocol on :8765. Proxy it under `/api` so a
    // plain browser tab (`pnpm web:dev`) talks to the core same-origin, with no
    // CORS change on the core. Open
    // `http://localhost:5173/?api=/api` for the live loop, or `/?fixtures` for
    // the no-backend loop.
    proxy: {
      "/api": {
        target: "http://127.0.0.1:8765",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, "") || "/",
      },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test-setup.ts"],
    include: ["src/**/*.test.{ts,tsx}", "pwa/**/*.test.{ts,tsx}"],
  },
});

// The PWA build — a static, installable bundle that runs with no core process.
//
// Same toolchain, same one `package.json`, a third entry: `pwa/` is its own Vite
// root so the page lands at the bundle root as `index.html` (the page is then
// `/cove/` on the website, not `/cove/pwa.html`). `base: "./"` keeps every asset
// relative, so the same bundle works at a domain root and under a subpath.

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  root: "pwa",
  base: "./",
  publicDir: "../pwa-public",
  plugins: [react()],
  build: {
    outDir: "../dist-pwa",
    emptyOutDir: true,
    target: "es2022",
  },
});

#!/usr/bin/env node
// Purpose: Build the PWA showcase and publish it into the DelfinFlow website as
//          a standalone page at /cove/.
// Usage:   pnpm --dir web deploy:pwa        (or: node web/scripts/deploy-pwa.mjs)
// Notes:   - The website is Astro with a static `public/` directory; the bundle
//            lands in `public/cove/` and is served at https://delfinflow.com/cove/.
//          - The script only stages files. Deployment is the website's own git
//            flow (Cloudflare Workers Builds on push) — this script never pushes.
//          - `--skip-build` reuses an existing `dist-pwa/` (useful when iterating
//            on the website side only).
//          - Follows the ai-usage-benchmark pattern: a repo-local script that
//            writes into ../delfin-flow-website, not a justfile recipe.

import { cp, rm, stat } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "..");
const repoRoot = resolve(webRoot, "..");
const dist = join(webRoot, "dist-pwa");
const site = resolve(repoRoot, "..", "delfin-flow-website");
const target = join(site, "public", "cove");

const skipBuild = process.argv.includes("--skip-build");

const run = (command, args, cwd) => {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
};

const exists = async (path) => {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
};

if (!(await exists(site))) {
  console.error(`deploy:pwa — website repo not found at ${site}`);
  process.exit(1);
}

if (!skipBuild) {
  console.log("deploy:pwa — building the PWA bundle");
  run("pnpm", ["build:pwa"], webRoot);
}

if (!(await exists(dist))) {
  console.error(`deploy:pwa — no bundle at ${dist} (run without --skip-build)`);
  process.exit(1);
}

console.log(`deploy:pwa — staging ${dist} → ${target}`);
await rm(target, { recursive: true, force: true });
await cp(dist, target, { recursive: true });

console.log(`
deploy:pwa — done. The page is served at https://delfinflow.com/cove/

Next (the website's own deploy flow — this script does not push):
  cd ${site}
  git add public/cove && git commit -m "site: publish the Cove browser showcase"
  git push        # Cloudflare Workers Builds deploys on push

Local check before pushing:
  pnpm --dir ${site} dev      # http://localhost:4321/cove/
`);

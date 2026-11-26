#!/usr/bin/env node
// Purpose: Render a URL in headless Chrome and print a *textual* view of it —
//          accessibility tree, visible element geometry, computed styles, and
//          console/page errors — so a text-only agent can reason about the page
//          (layout, regions, spacing) without seeing pixels.
// Usage: node scripts/inspect.mjs [URL] [options]
//   --depth N          DOM depth for the geometry outline (default 6)
//   --styles SEL,SEL   computed styles for the first match of each selector
//   --screenshot PATH  also write a full-page PNG (for a human to look at)
//   --json             machine-readable output instead of the text report
//   --chrome PATH      browser binary (default $COVE_CHROME or google-chrome)
//   URL                defaults to http://localhost:5173/?fixtures
// Notes:
//   - Uses playwright-core with the *system* Chrome: no browser download.
//   - The accessibility tree and geometry are the agent's "eyes"; the PNG is
//     for a human reviewer, not the agent.
//   - Project-local dev tool (versioned with web/), not a general script.

import { chromium } from "playwright-core";

const argv = process.argv.slice(2);
const opts = {
  url: "http://localhost:5173/?fixtures",
  depth: 6,
  styles: "",
  screenshot: "",
  json: false,
  chrome: process.env.COVE_CHROME ?? "/usr/bin/google-chrome",
  viewport: "1366x768",
};
const positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === "--json") opts.json = true;
  else if (a === "--depth") opts.depth = Number(argv[++i]);
  else if (a === "--styles") opts.styles = argv[++i] ?? "";
  else if (a === "--screenshot") opts.screenshot = argv[++i] ?? "";
  else if (a === "--chrome") opts.chrome = argv[++i] ?? opts.chrome;
  else if (a.startsWith("-")) {
    console.error(`inspect: unknown option ${a}`);
    process.exit(2);
  } else positional.push(a);
}
if (positional.length > 0) opts.url = positional[0];

const [width, height] = opts.viewport.split("x").map(Number);

const browser = await chromium.launch({ executablePath: opts.chrome, headless: true });
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
const page = await context.newPage();

const messages = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") messages.push(`${m.type()}: ${m.text()}`);
});
page.on("pageerror", (e) => messages.push(`pageerror: ${e.message}`));
page.on("response", (r) => {
  if (r.status() >= 400) messages.push(`HTTP ${r.status()}: ${r.url()}`);
});
page.on("requestfailed", (r) =>
  messages.push(`requestfailed: ${r.url()} (${r.failure()?.errorText ?? "?"})`),
);

let navError = null;
try {
  await page.goto(opts.url, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await page
    .waitForFunction(
      () => {
        const root = document.querySelector("#root") ?? document.body;
        return root !== null && root.children.length > 0;
      },
      { timeout: 15_000 },
    )
    .catch(() => {});
  await page.waitForTimeout(400);
} catch (e) {
  navError = String(e);
}

const geo = await page.evaluate((depth) => {
  const box = (r) => [r.x, r.y, r.width, r.height].map((n) => Math.round(n));
  const nodes = [];
  const walk = (el, d) => {
    if (d > depth) return;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || r.width === 0 || r.height === 0) return;
    const direct = Array.from(el.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent.trim())
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    nodes.push({
      d,
      tag: el.tagName.toLowerCase(),
      id: el.id || null,
      cls: (el.getAttribute("class") || "").split(/\s+/).filter(Boolean).slice(0, 4),
      role: el.getAttribute("role") || null,
      label: el.getAttribute("aria-label") || null,
      box: box(r),
      text: direct ? direct.slice(0, 80) : null,
    });
    for (const child of el.children) walk(child, d + 1);
  };
  walk(document.body, 0);
  return { title: document.title, url: location.href, nodes };
}, opts.depth);

const a11y = await page
  .locator("body")
  .ariaSnapshot()
  .catch(() => "(accessibility snapshot unavailable)");

let styles = [];
if (opts.styles) {
  const selectors = opts.styles.split(",").map((s) => s.trim()).filter(Boolean);
  styles = await page.evaluate((sels) => {
    const pick = (el, sel) => {
      if (!el) return { sel, missing: true };
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        sel,
        box: [r.x, r.y, r.width, r.height].map((n) => Math.round(n)),
        display: cs.display,
        position: cs.position,
        flex: cs.flex,
        width: cs.width,
        height: cs.height,
        fontSize: cs.fontSize,
        lineHeight: cs.lineHeight,
        color: cs.color,
        background: cs.backgroundColor,
        borderRadius: cs.borderRadius,
        border: cs.border,
        overflow: cs.overflow,
      };
    };
    return sels.map((sel) => pick(document.querySelector(sel), sel));
  }, selectors);
}

if (opts.screenshot) {
  await page.screenshot({ path: opts.screenshot, fullPage: true });
}

await browser.close();

if (opts.json) {
  console.log(JSON.stringify({ ...geo, console: messages, a11y, styles, navError }, null, 2));
  process.exit(0);
}

const rule = (s) => `\n── ${s} ${"─".repeat(Math.max(0, 60 - s.length))}`;
console.log(`URL:   ${geo.url}`);
console.log(`Title: ${geo.title}`);
console.log(`View:  ${width}x${height}`);
if (navError) console.log(`NAVIGATION ERROR: ${navError}`);
console.log(`Console: ${messages.length} message(s)`);
for (const line of messages) console.log(`  ${line}`);

console.log(rule("Accessibility"));
console.log(a11y);

console.log(rule(`Geometry (visible, depth <= ${opts.depth})`));
for (const n of geo.nodes) {
  const id = n.id ? `#${n.id}` : "";
  const cls = n.cls.length ? `.${n.cls.join(".")}` : "";
  const role = n.role ? ` role=${n.role}` : "";
  const label = n.label ? ` label="${n.label}"` : "";
  const text = n.text ? `  "${n.text}"` : "";
  const [x, y, w, h] = n.box;
  console.log(`${"  ".repeat(n.d)}${n.tag}${id}${cls}${role}${label}  [${x},${y} ${w}x${h}]${text}`);
}

if (styles.length > 0) {
  console.log(rule("Computed styles"));
  for (const s of styles) {
    if (s.missing) {
      console.log(`${s.sel}: (no match)`);
      continue;
    }
    console.log(
      `${s.sel}: [${s.box.join(", ")}] display=${s.display} flex=${s.flex} ` +
        `size=${s.width}x${s.height} font=${s.fontSize}/${s.lineHeight} ` +
        `color=${s.color} bg=${s.background} radius=${s.borderRadius}`,
    );
  }
}

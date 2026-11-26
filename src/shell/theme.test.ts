// Contrast verification on the real token pairs (theme.md §2, design §4.5).
//
// The values are read from the shipped `styles.css`, so a token edit that
// breaks the floor fails here — the rule is "any new or changed pair is
// re-verified before it ships".

import { readFileSync } from "node:fs";
import { resolve as pathResolve } from "node:path";

import { describe, expect, it } from "vitest";

// Read the shipped CSS directly so the check follows the real token values.
// Comments are stripped first: a comment before a declaration would otherwise
// merge into its key and hide the token.
const css = readFileSync(pathResolve(process.cwd(), "src/styles.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

type Tokens = Readonly<Record<string, string>>;

const block = (selector: string): Tokens => {
  const at = css.indexOf(selector);
  if (at < 0) throw new Error(`selector ${selector} not found in styles.css`);
  const open = css.indexOf("{", at);
  const close = css.indexOf("}", open);
  const tokens: Record<string, string> = {};
  for (const declaration of css.slice(open + 1, close).split(";")) {
    const colon = declaration.indexOf(":");
    if (colon < 0) continue;
    const key = declaration.slice(0, colon).trim();
    if (!key.startsWith("--")) continue;
    tokens[key] = declaration.slice(colon + 1).trim();
  }
  return tokens;
};

const light = block(":root {");
const darkOverrides = block(':root[data-theme="dark"] {');
const dark: Tokens = { ...light, ...darkOverrides };

const resolve = (tokens: Tokens, name: string): string => {
  const value = tokens[name];
  if (value === undefined) throw new Error(`missing token ${name}`);
  const reference = /var\((--[a-z0-9-]+)\)/.exec(value);
  if (reference?.[1] !== undefined) return resolve(tokens, reference[1]);
  return value;
};

const channel = (hex: string): number => parseInt(hex, 16) / 255;
const luminance = (hex: string): number => {
  const c = hex.replace("#", "");
  const [r = "0", g = "0", b = "0"] = [
    c.slice(0, 2),
    c.slice(2, 4),
    c.slice(4, 6),
  ];
  const linear = (v: number): number => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(channel(r)) + 0.7152 * linear(channel(g)) + 0.0722 * linear(channel(b));
};

const ratio = (tokens: Tokens, foreground: string, background: string): number => {
  const l1 = luminance(resolve(tokens, foreground));
  const l2 = luminance(resolve(tokens, background));
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
};

interface Pair {
  readonly fg: string;
  readonly bg: string;
  readonly floor: number;
}

const normal: readonly Pair[] = [
  { fg: "--text", bg: "--surface", floor: 4.5 },
  { fg: "--text-muted", bg: "--surface", floor: 4.5 },
  { fg: "--accent-strong", bg: "--surface-raised", floor: 4.5 },
  { fg: "--on-accent", bg: "--accent-strong", floor: 4.5 },
  { fg: "--status-done", bg: "--surface", floor: 4.5 },
  { fg: "--status-blocked", bg: "--surface", floor: 4.5 },
  { fg: "--status-approval", bg: "--surface", floor: 4.5 },
  { fg: "--diff-add-text", bg: "--diff-add-bg", floor: 4.5 },
  { fg: "--diff-del-text", bg: "--diff-del-bg", floor: 4.5 },
];

describe("theme contrast", () => {
  it.each([
    ["light", light],
    ["dark", dark],
  ] as const)("clears the WCAG floor in %s", (name, tokens) => {
    const report = normal.map((pair) => {
      const value = ratio(tokens, pair.fg, pair.bg);
      return `${name} ${pair.fg} on ${pair.bg}: ${value.toFixed(2)} (floor ${pair.floor})`;
    });
    // eslint-disable-next-line no-console
    console.log(`\n${report.join("\n")}`);
    for (const pair of normal) {
      expect(ratio(tokens, pair.fg, pair.bg)).toBeGreaterThanOrEqual(pair.floor);
    }
  });

  it("resolves every semantic token to a colour with no missing reference", () => {
    for (const name of [
      "--bg",
      "--surface",
      "--surface-raised",
      "--surface-sunken",
      "--text",
      "--text-muted",
      "--text-faint",
      "--border",
      "--border-strong",
      "--accent",
      "--accent-strong",
      "--accent-soft",
      "--on-accent",
      "--selected",
      "--focus",
      "--status-open",
      "--status-progress",
      "--status-done",
      "--status-blocked",
      "--status-approval",
      "--diff-add-bg",
      "--diff-add-text",
      "--diff-del-bg",
      "--diff-del-text",
      "--diff-hunk-bg",
      "--diff-context-text",
      "--conflict",
    ]) {
      expect(resolve(light, name)).toMatch(/^#|^rgb/);
      expect(resolve(dark, name)).toMatch(/^#|^rgb/);
    }
  });
});

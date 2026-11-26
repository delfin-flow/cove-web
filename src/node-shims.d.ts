// Minimal ambient shims for the Node APIs used by tests.
//
// The project deliberately does not install `@types/node`; only the contrast
// test needs `fs`/`path`/`process` to read the shipped stylesheet, so it
// declares exactly that surface here.

declare module "node:fs" {
  export function readFileSync(path: string, encoding: "utf8"): string;
}

declare module "node:path" {
  export function resolve(...parts: readonly string[]): string;
}

declare const process: { cwd(): string };

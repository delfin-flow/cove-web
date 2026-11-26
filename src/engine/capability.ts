// The capability wire format — a plain-text protocol inside an answer.
//
// Models without tool-calling (the PWA's SmolLM2) still have to be able to ask
// for an action, so an answer carries blocks like:
//
//   <capability>{"call":"ui.set_text","args":{"slot":"form-summary","text":"…"}}</capability>
//
// This module is the **wire parser only**: it strips the blocks from the
// visible answer and reads their shape. It never decides whether a call is
// allowed, never touches the DOM and never executes anything — the widget
// renders, the host validates and performs (`docs/pwa-capabilities.md` §2).
//
// Refusals here are structural (a block that is not JSON, has no `call`, or
// carries a non-scalar argument). Policy — grants, declared slots, HTML
// payloads, allowed argument names — belongs to the host, which must also
// journal a refusal and spend the grant.

/** A value an argument may carry: JSON scalars, nothing else. */
export type CapabilityArg = string | number | boolean;

export interface CapabilityRequest {
  /** Stable per-turn id assigned by the widget (`<messageId>:<index>`). */
  readonly id: string;
  readonly call: string;
  readonly args: Readonly<Record<string, CapabilityArg>>;
}

export interface CapabilityBlock {
  /** Position of the block in the answer (0-based). */
  readonly index: number;
  readonly call: string | null;
  readonly args: Readonly<Record<string, CapabilityArg>>;
  /** Why the block could not be read; `null` when it parsed. */
  readonly error: string | null;
  /** The block's own text, for the journal and for debugging. */
  readonly raw: string;
}

export interface ParsedAnswer {
  /** The answer with every block removed — what the owner reads. */
  readonly visible: string;
  readonly blocks: readonly CapabilityBlock[];
}

const BLOCK = /<capability>([\s\S]*?)<\/capability>/gi;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const isScalar = (value: unknown): value is CapabilityArg =>
  typeof value === "string" || typeof value === "boolean" ||
  (typeof value === "number" && Number.isFinite(value));

const readBlock = (raw: string, index: number): CapabilityBlock => {
  const refuse = (error: string): CapabilityBlock => ({
    index,
    call: null,
    args: {},
    error,
    raw,
  });
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return refuse("the block is not valid JSON");
  }
  const record = asRecord(parsed);
  if (record === null) return refuse("the block is not a JSON object");
  const call = record.call;
  if (typeof call !== "string" || call.trim().length === 0) {
    return refuse("the block names no call");
  }
  const rawArgs = record.args ?? {};
  const args = asRecord(rawArgs);
  if (args === null) return refuse("the call's args are not an object");
  const accepted: Record<string, CapabilityArg> = {};
  for (const [key, value] of Object.entries(args)) {
    if (!isScalar(value)) {
      return refuse(`the argument "${key}" is not a scalar value`);
    }
    accepted[key] = value;
  }
  return { index, call: call.trim(), args: accepted, error: null, raw };
};

/**
 * Split an answer into its visible text and its capability calls, in order.
 * The block is removed from the text entirely — the turn shows an execution
 * row in its place, never the raw JSON.
 */
export const parseCapabilityAnswer = (text: string): ParsedAnswer => {
  const blocks: CapabilityBlock[] = [];
  let visible = "";
  let cursor = 0;
  for (const match of text.matchAll(BLOCK)) {
    const at = match.index ?? 0;
    visible += text.slice(cursor, at);
    blocks.push(readBlock((match[1] ?? "").trim(), blocks.length));
    cursor = at + match[0].length;
  }
  if (blocks.length === 0) return { visible: text, blocks };
  visible += text.slice(cursor);
  return {
    visible: visible
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    blocks,
  };
};

// Explicit context attachments (S32) — the pure rules behind the chips.
//
// A cold-start chat has no operand. The user attaches exactly what the session
// should see: a file, an inclusive line range, a pasted note, or a directory (a
// *source*, never a workspace). This module owns the labels, the stable chip
// keys and the clarify-before-categorise rule for a dropped note. Prompt
// assembly is **not** here (S33): the core renders the message from the items.
// No I/O, no transport.

import type { ContextItem, ContextOrigin, TrustLevel } from "../client";

/** The four ways a dropped note can be filed — or `null` = ask first. */
export type DropCategory = "task" | "note" | "handoff" | "context";

const truncate = (text: string, max = 60): string => {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
};

const basename = (path: string): string => {
  const segments = path.split(/[\\/]/);
  return segments[segments.length - 1] ?? path;
};

/** A short chip label — the source, never the whole note. */
export const contextItemLabel = (item: ContextItem): string => {
  switch (item.kind) {
    case "note":
      // The whole note is the label; the row clips it with an ellipsis at the
      // panel's edge, so the available width decides, not a character count.
      return truncate(item.text ?? "", 1_000);
    case "range":
      return `${item.path ?? ""}:${item.start ?? "?"}-${item.end ?? "?"}`;
    case "dir": {
      const path = item.path ?? "";
      return path.endsWith("/") ? path : `${path}/`;
    }
    case "file":
      return basename(item.path ?? "");
    case "chat":
      return `chat · ${truncate(item.text ?? basename(item.path ?? ""))}`;
    case "research":
      return `research · ${truncate(item.text ?? basename(item.path ?? ""))}`;
  }
};

/** The compact provenance a chip shows (S33). */
export interface ContextProvenance {
  readonly origin: ContextOrigin;
  readonly trust: TrustLevel;
  /** The item was derived and carries its sources' (weakest) trust. */
  readonly inherited: boolean;
}

/**
 * Provenance for a chip. Pre-S33 items carry no fields: they are user-selected
 * and untrusted, which is also the safe reading of a derived item that does not
 * report a trust level — a summary never becomes trusted by itself.
 */
export const contextItemProvenance = (item: ContextItem): ContextProvenance => ({
  origin: item.origin ?? "user-selected",
  trust: item.trust_level ?? "untrusted",
  inherited: (item.derived_from?.length ?? 0) > 0,
});

/** A stable identity for a chip (used for de-duplication and removal). */
export const contextItemKey = (item: ContextItem): string =>
  [item.kind, item.path ?? "", item.start ?? "", item.end ?? "", item.text ?? ""].join(
    "\u0000",
  );

const EXPLICIT = /^\s*(task|note|handoff|hand[\s-]?off|context)\s*[:\-–—]/i;
const HANDOFF_CUES = /\b(handoff|hand[\s-]?off|delegate|for the agent|assign to)\b/i;
const CONTEXT_CUES = /^(context|reference|attach)\b|\buse (this|it) as context\b/i;
const TASK_CUES =
  /^(?:please\s+)?(add|fix|build|make|check|review|update|write|create|remove|delete|rename|implement|refactor|test|run|send|email|plan|investigate|look into|move|clean up)\b|\b(to[\s-]?do|task)\b/i;
const NOTE_CUES = /^(note|remember|idea|thought|fyi|brainstorm)\b|\bremember (that|to)\b/i;

/**
 * Classify a dropped note. `null` is the honest answer when several categories
 * fit: the assistant asks a short question instead of guessing.
 */
export const categoriseNote = (text: string): DropCategory | null => {
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;

  const explicit = EXPLICIT.exec(trimmed);
  if (explicit !== null) {
    const word = explicit[1]?.toLowerCase() ?? "";
    if (word.startsWith("hand")) return "handoff";
    if (word === "task" || word === "note" || word === "context") return word;
  }
  if (HANDOFF_CUES.test(trimmed)) return "handoff";
  if (CONTEXT_CUES.test(trimmed)) return "context";
  if (TASK_CUES.test(trimmed)) return "task";
  if (NOTE_CUES.test(trimmed)) return "note";
  return null;
};

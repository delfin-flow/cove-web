// The citation contract — how a rendered widget item declares what it points
// at. Widgets emit citations as data attributes; the shell turns the declared
// citation (never a DOM scrape) into a context item. A citation carries the
// source file and the inclusive 1-based line span when the item comes from a
// file; notes carry their visible text. No I/O.

import type { ContextItem, ContextItemKind } from "../client";

export interface Citation {
  readonly kind: ContextItemKind;
  readonly path?: string;
  /** Inclusive, 1-based. */
  readonly start?: number;
  readonly end?: number;
  /** Notes only — the visible text. */
  readonly text?: string;
  readonly label: string;
}

/** The attachment a citation becomes: user-selected and untrusted reference data. */
export const citationToItem = (citation: Citation): ContextItem => {
  const base = {
    origin: "user-selected" as const,
    trust_level: "untrusted" as const,
  };
  switch (citation.kind) {
    case "note":
      return { ...base, kind: "note", text: citation.text ?? "" };
    case "range":
      return {
        ...base,
        kind: "range",
        path: citation.path,
        start: citation.start,
        end: citation.end,
      };
    case "file":
    case "dir":
      return { ...base, kind: citation.kind, path: citation.path };
    default:
      return { ...base, kind: "note", text: citation.label };
  }
};

/** The attributes a citable element carries (spread onto the element). */
export const citationAttributes = (
  citation: Citation,
): { readonly "data-citable": string; readonly "data-citation": string } => ({
  "data-citable": "",
  "data-citation": JSON.stringify(citation),
});

/** Parse a declared citation back from the DOM attribute. */
export const parseCitation = (value: string | null): Citation | null => {
  if (value === null || value.length === 0) return null;
  try {
    const parsed = JSON.parse(value) as Partial<Citation>;
    if (
      (parsed.kind === "file" || parsed.kind === "range" || parsed.kind === "note" || parsed.kind === "dir") &&
      typeof parsed.label === "string"
    ) {
      return parsed as Citation;
    }
  } catch {
    // A malformed declaration is not a citation.
  }
  return null;
};

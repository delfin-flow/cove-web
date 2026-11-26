// Clickable paths inside chat text.
//
// Anything the transcript mentions — a tool argument, a tool's output, a
// sentence in the answer — may name a file the owner wants to read. This turns
// those tokens into buttons that open the document viewer, so a mention is
// never a dead end.
//
// Detection is deliberately conservative: an absolute or `~/` path, or a token
// with a known file extension. Bare filenames are included because tools print
// them; if the core cannot resolve one, the viewer says so.

import type { ReactNode } from "react";

const EXT = "md|markdown|rs|ts|tsx|js|jsx|json|toml|yaml|yml|py|sh|txt|html|css|lock";
const SEG = String.raw`[\w.@:+\-]`;

// Three shapes are worth linking: an absolute path of at least two segments, a
// short absolute path with a known extension, and a bare filename with one.
// A single `/word` is not enough — `ls handoffs/open` must not link `/open`.
// `String.raw`, because a template literal would eat `\w` as an unknown escape.
const TOKEN = new RegExp(
  String.raw`(?<![\w:])(~?\/(?:${SEG}+\/)+${SEG}+(?:\.[\w]+)?)|(~?\/${SEG}+\.(?:${EXT}))|((?:${SEG}+\/)*${SEG}+\.(?:${EXT}))`,
  "g",
);

/** Trim the punctuation a sentence (or JSON) puts next to a path. */
const trim = (value: string): string => value.replace(/[.,;:)\]}'"`]+$/, "");

export interface PathTextProps {
  readonly text: string;
  readonly onOpen: (path: string) => void;
}

export const PathText = ({ text, onOpen }: PathTextProps): ReactNode => {
  const nodes: ReactNode[] = [];
  let last = 0;
  let key = 0;

  for (const match of text.matchAll(TOKEN)) {
    const raw = match[0];
    const path = trim(raw);
    if (path.length === 0) continue;
    const start = match.index ?? 0;
    if (start > last) nodes.push(text.slice(last, start));
    nodes.push(
      <button
        key={`path-${key++}`}
        type="button"
        className="path-link"
        title={`Open ${path}`}
        onClick={() => onOpen(path)}
      >
        {path}
      </button>,
    );
    last = start + path.length;
  }

  if (last < text.length) nodes.push(text.slice(last));
  return <>{nodes}</>;
};

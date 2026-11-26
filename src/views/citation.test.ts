import { describe, expect, it } from "vitest";

import { citationToItem, parseCitation } from "./citation";

describe("the citation contract", () => {
  it("maps a range to an untrusted user-selected item", () => {
    expect(
      citationToItem({ kind: "range", path: "/a/b.md", start: 2, end: 9, label: "lines" }),
    ).toEqual({
      kind: "range",
      path: "/a/b.md",
      start: 2,
      end: 9,
      origin: "user-selected",
      trust_level: "untrusted",
    });
  });

  it("maps a file, a directory and a note", () => {
    expect(citationToItem({ kind: "file", path: "/a/b.md", label: "b" })).toMatchObject({
      kind: "file",
      path: "/a/b.md",
    });
    expect(citationToItem({ kind: "dir", path: "/a", label: "a" })).toMatchObject({
      kind: "dir",
      path: "/a",
    });
    expect(citationToItem({ kind: "note", text: "hello", label: "note" })).toMatchObject({
      kind: "note",
      text: "hello",
    });
  });

  it("round-trips a declared citation through the DOM attribute", () => {
    const citation = { kind: "range" as const, path: "/a", start: 1, end: 3, label: "a" };
    expect(parseCitation(JSON.stringify(citation))).toEqual(citation);
    expect(parseCitation("not json")).toBeNull();
    expect(parseCitation(JSON.stringify({ kind: "bogus", label: "x" }))).toBeNull();
  });
});

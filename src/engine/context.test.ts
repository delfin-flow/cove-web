import { describe, expect, it } from "vitest";

import type { ContextItem } from "../client";
import { categoriseNote, contextItemLabel, contextItemKey } from "./context";

describe("explicit context items (S32)", () => {
  it("labels every kind without dumping the whole note", () => {
    expect(contextItemLabel({ kind: "file", path: "/a/b.md" })).toBe("b.md");
    expect(contextItemLabel({ kind: "range", path: "/a/b.md", start: 2, end: 9 })).toBe(
      "/a/b.md:2-9",
    );
    expect(contextItemLabel({ kind: "dir", path: "/a" })).toBe("/a/");
    // The label is the whole note; the row clips it at the panel's edge.
    expect(contextItemLabel({ kind: "note", text: "x".repeat(100) })).toHaveLength(100);
  });

  it("gives identical items the same key and different items distinct keys", () => {
    const range: ContextItem = { kind: "range", path: "/a", start: 1, end: 2 };
    expect(contextItemKey(range)).toBe(contextItemKey({ ...range }));
    expect(contextItemKey(range)).not.toBe(
      contextItemKey({ ...range, end: 3 }),
    );
  });
});

describe("clarify before categorising a dropped note", () => {
  it("uses an explicit category prefix when the user gave one", () => {
    expect(categoriseNote("task: send the invoice")).toBe("task");
    expect(categoriseNote("Note: the budget is not final")).toBe("note");
    expect(categoriseNote("hand-off: give this to the agent")).toBe("handoff");
    expect(categoriseNote("context: quarterly numbers")).toBe("context");
  });

  it("recognises a clear cue", () => {
    expect(categoriseNote("Please review the contract")).toBe("task");
    expect(categoriseNote("remember that the client prefers email")).toBe("note");
    expect(categoriseNote("delegate this to the agent")).toBe("handoff");
  });

  it("asks instead of guessing when several categories fit", () => {
    expect(categoriseNote("The client mentioned they might move in spring")).toBeNull();
    expect(categoriseNote("   ")).toBeNull();
  });
});

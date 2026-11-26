import { describe, expect, it } from "vitest";

import type { ResolvedWidget } from "../client";
import {
  collectWidgets,
  defaultComposition,
  defaultLayoutNode,
  defaultPage,
  effectiveFocus,
  structuralPage,
  workspaceSummaries,
} from "./layout";

const findWidget = (id: string): ResolvedWidget => {
  const widget = collectWidgets(defaultLayoutNode()).find((w) => w.id === id);
  if (widget === undefined) throw new Error(`widget ${id} not found`);
  return widget;
};

describe("default composition", () => {
  it("is the chat-first home tree — top bar, rail, chat, status bar", () => {
    const root = defaultLayoutNode();
    expect(root.kind).toBe("split");
    if (root.kind !== "split") return;
    expect(root.direction).toBe("column");
    // Three bands: the top bar spans the full width above the rail (2026-11-17).
    expect(root.children).toHaveLength(3);
    const [top, middle, status] = root.children;
    expect(top?.node.kind).toBe("bar");
    if (top?.node.kind === "bar") {
      expect(top.node.id).toBe("top-bar");
      expect(top.node.size).toBe(50);
    }
    expect(status?.node.kind).toBe("bar");
    if (status?.node.kind === "bar") expect(status.node.size).toBe(28);
    expect(middle?.node.kind).toBe("split");
    if (middle?.node.kind !== "split") return;
    const [rail, rest] = middle.node.children;
    expect(rail?.node.kind).toBe("rail");
    if (rail?.node.kind === "rail") expect(rail.node.size).toBe(50);
    expect(rest?.node.kind).toBe("split");
  });

  it("shows only the chat while the shell is shaped", () => {
    expect(collectWidgets(defaultLayoutNode()).map((w) => w.id)).toEqual(["chat"]);
  });

  it("carries the home binding and no directory", () => {
    const composition = defaultComposition();
    expect(composition.active).toBe("home");
    expect(composition.workspaces.map((w) => w.id)).toEqual(["home"]);
    expect(composition.workspaces[0]?.focus).toBeNull();
  });

  it("summarises workspaces with an empty focus and active flag", () => {
    const summaries = workspaceSummaries(defaultComposition());
    expect(summaries).toHaveLength(1);
    expect(summaries[0]?.focus).toBe("");
    expect(summaries[0]?.active).toBe(true);
  });

  it("resolves a widget focus from its override, else the workspace", () => {
    const page = defaultPage();
    expect(effectiveFocus(findWidget("chat"), page)).toBe("");
    expect(effectiveFocus({ id: "x", lens: "office", focus: "/work" }, page)).toBe("/work");
  });

  it("builds a structural page from the composition (the fallback)", () => {
    const page = structuralPage(defaultComposition(), undefined);
    expect(page.workspace.id).toBe("home");
    expect(page.workspace.focus).toBe("");
    expect(collectWidgets(page.layout).map((w) => w.id)).toEqual(["chat"]);
  });
});

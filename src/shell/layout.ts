// The composition default — the frontend mirror of the core's resolved tree (S29).
//
// The core parses `layout.json` and returns a `ResolvedComposition` (structural)
// or a `ResolvedPage` (lens-resolved); the shell renders that tree, never
// hard-coded geometry. This module carries only the built-in default, used as
// the safe fallback while the config/layout calls are in flight or unavailable
// (design §4.2: never unlaunchable). It mirrors `config::default_workspaces`.

import type {
  ResolvedComposition,
  ResolvedNode,
  ResolvedPage,
  ResolvedWidget,
  ResolvedWorkspace,
  WorkspaceSummary,
} from "../client";

const widget = (id: string, lens: string | null = null): ResolvedWidget => ({
  id,
  lens,
  focus: null,
  config: null,
  resolved_lens: undefined,
});

/**
 * The built-in default page tree — the chat-first home view.
 *
 * Three horizontal bands (owner, 2026-11-17): the top bar runs the full width,
 * then the rail beside the widget area, then the status bar. The top bar is no
 * longer nested inside the content column, so it sits above the rail too.
 */
export const defaultLayoutNode = (): ResolvedNode => ({
  kind: "split",
  direction: "column",
  children: [
    { weight: 0, node: { kind: "bar", id: "top-bar", size: 50, widgets: [] } },
    {
      weight: 1,
      node: {
        kind: "split",
        direction: "row",
        children: [
          { weight: 0, node: { kind: "rail", size: 50 } },
          {
            weight: 1,
            node: {
              kind: "split",
              direction: "row",
              children: [
                { weight: 1, node: { kind: "stack", widgets: [widget("chat")] } },
                {
                  weight: 2,
                  node: {
                    kind: "stack",
                    // Right-hand widgets hidden while the shell is shaped
                    // (2026-10-30). Restore: global-context, context-store,
                    // chat-history, activity.
                    widgets: [],
                  },
                },
              ],
            },
          },
        ],
      },
    },
    { weight: 0, node: { kind: "bar", id: "status-bar", size: 28, widgets: [] } },
  ],
});

/** The built-in default binding: the chat, with no directory. */
export const defaultWorkspace = (): ResolvedWorkspace => ({
  id: "home",
  title: "Chat",
  icon: "chat",
  focus: null,
  view: "home",
  layout: defaultLayoutNode(),
});

/** The built-in default composition, used before the config call resolves. */
export const defaultComposition = (): ResolvedComposition => ({
  active: "home",
  workspaces: [defaultWorkspace()],
});

/** The built-in default page, used before the layout call resolves. */
export const defaultPage = (): ResolvedPage => ({
  workspace: {
    id: "home",
    title: "Chat",
    icon: "chat",
    focus: "",
    view: "home",
    active: true,
  },
  layout: defaultLayoutNode(),
  warnings: [],
});

/** Every widget in a tree, in render order. */
export const collectWidgets = (node: ResolvedNode): readonly ResolvedWidget[] => {
  switch (node.kind) {
    case "rail":
      return [];
    case "bar":
    case "stack":
      return node.widgets;
    case "split":
      return node.children.flatMap((child) => collectWidgets(child.node));
  }
};

/** The effective focus of a widget: its override, else the workspace focus. */
export const effectiveFocus = (widget: ResolvedWidget, page: ResolvedPage): string =>
  widget.focus ?? page.workspace.focus;

/** The workspace switcher summaries, in rail order. A binding with no
 * directory reports an empty focus — there is no implicit Office fallback. */
export const workspaceSummaries = (
  composition: ResolvedComposition,
): readonly WorkspaceSummary[] =>
  composition.workspaces.map((workspace) => ({
    id: workspace.id,
    title: workspace.title,
    icon: workspace.icon,
    focus: workspace.focus ?? "",
    active: workspace.id === composition.active,
  }));

/** One workspace by id, falling back to the active one then the first. */
export const activeWorkspace = (
  composition: ResolvedComposition,
  id?: string,
): ResolvedWorkspace | undefined =>
  composition.workspaces.find((w) => w.id === id) ??
  composition.workspaces.find((w) => w.id === composition.active) ??
  composition.workspaces[0];

/**
 * Build a structural page from the composition when the lens-resolved `layout`
 * command is unavailable. Widgets keep `resolved_lens: undefined`, which the
 * shell treats as "not yet resolved" and renders against the declared lens.
 */
export const structuralPage = (
  composition: ResolvedComposition,
  workspaceId: string | undefined,
): ResolvedPage => {
  const workspace = activeWorkspace(composition, workspaceId);
  if (workspace === undefined) return defaultPage();
  return {
    workspace: {
      id: workspace.id,
      title: workspace.title,
      icon: workspace.icon,
      focus: workspace.focus ?? "",
      active: workspace.id === composition.active,
    },
    layout: workspace.layout,
    warnings: [],
  };
};

// BROWSER SUBSET — the in-page workspace values.
//
// The browser core has no Office: no files, no change sets, no log. What it can
// answer is the composition the shell renders — one chat page with no directory,
// mirroring the core's built-in default (`crate config::default_workspaces`).
// Keeping the tree here means the browser core needs no shell import.

import type {
  ConfigReport,
  ResolvedComposition,
  ResolvedNode,
  ResolvedPage,
  WorkspaceSummary,
} from "../client/protocol";

const chatNode = (): ResolvedNode => ({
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
                {
                  weight: 1,
                  node: {
                    kind: "stack",
                    widgets: [
                      {
                        id: "chat",
                        lens: null,
                        focus: null,
                        config: null,
                        resolved_lens: undefined,
                      },
                    ],
                  },
                },
                { weight: 2, node: { kind: "stack", widgets: [] } },
              ],
            },
          },
        ],
      },
    },
    { weight: 0, node: { kind: "bar", id: "status-bar", size: 28, widgets: [] } },
  ],
});

export const browserComposition = (): ResolvedComposition => ({
  active: "home",
  workspaces: [
    {
      id: "home",
      title: "Chat",
      icon: "chat",
      focus: null,
      view: "home",
      layout: chatNode(),
    },
  ],
});

export const browserWorkspaces = (): readonly WorkspaceSummary[] => [
  { id: "home", title: "Chat", icon: "chat", focus: "", view: "home", active: true },
];

export const browserPage = (): ResolvedPage => ({
  workspace: { id: "home", title: "Chat", icon: "chat", focus: "", view: "home", active: true },
  layout: chatNode(),
  warnings: [],
});

export const browserWarnings: readonly string[] = [
  "BROWSER SUBSET — this build runs the chat and the default page in the tab. Files, change sets, tools and the Office are unavailable; every other action reports that it is unsupported.",
];

export const browserConfig = (
  appearance: ConfigReport["general"]["defaults"]["appearance"],
  model: string | null,
): ConfigReport => ({
  config_dir: "browser://cove/config",
  general_path: "browser://cove/config.json",
  layout_path: "browser://cove/layout.json",
  general: {
    schema: 1,
    providers: { engine: "browser", model, entries: [] },
    paths: { office: null },
    defaults: { appearance, confirm_destructive: true },
  },
  layout: browserComposition(),
  warnings: browserWarnings,
});

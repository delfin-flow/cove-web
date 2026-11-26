import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  LENS_VIEW_SCHEMA,
  type ChangeSet,
  type LensView,
  type ResolvedNode,
  type ResolvedPage,
  type WorkspaceSummary,
} from "../client";
import { initialChatState } from "../engine/chat-state";
import type { EngineChat } from "../engine/useEngineSession";
import { defaultPage } from "./layout";
import { AppShell } from "./Shell";

const officeView: LensView = {
  schema: LENS_VIEW_SCHEMA,
  version: 1,
  lens: "office",
  lens_version: 1,
  focus: "/office",
  data: {
    view: "cove.lens.office",
    root: "/office",
    plan: {
      sections: [
        {
          title: "Now",
          active: true,
          line_start: 3,
          line_end: 9,
          items: [{ what: "Ship S29", next_action: "render", line_start: 5, line_end: 7 }],
        },
      ],
    },
    handoffs: [
      { stem: "h1", path: "/office/handoffs/open/h1.md", title: "Fix the shell", status: "open", content: "" },
      { stem: "h2", path: "/office/handoffs/done/h2.md", title: "Old task", status: "done", content: "" },
    ],
    todo: [{ name: "note.md", path: "/office/todo/note.md", title: "A note", is_dir: false }],
    docs: [],
  },
};

/** Mark every declared lens widget as resolved to the office lens. */
const resolveOffice = (node: ResolvedNode): ResolvedNode => {
  switch (node.kind) {
    case "rail":
      return node;
    case "bar":
      return { ...node, widgets: node.widgets.map((w) => (w.lens ? { ...w, resolved_lens: "office" } : w)) };
    case "stack":
      return { ...node, widgets: node.widgets.map((w) => (w.lens ? { ...w, resolved_lens: "office" } : w)) };
    case "split":
      return { ...node, children: node.children.map((c) => ({ ...c, node: resolveOffice(c.node) })) };
  }
};

const widget = (id: string, lens: string | null = null) => ({
  id,
  lens,
  focus: null,
  config: null,
  resolved_lens: undefined,
});

/** The office view template — the arrangement the Office page still uses. */
const officeLayout = (): ResolvedNode => ({
  kind: "split",
  direction: "column",
  children: [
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
              direction: "column",
              children: [
                { weight: 0, node: { kind: "bar", id: "top-bar", size: 50, widgets: [] } },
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
                          widgets: [
                            widget("plan", "office"),
                            widget("open-handoffs", "office"),
                            widget("closed-handoffs", "office"),
                          ],
                        },
                      },
                    ],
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

const resolvedPage = (): ResolvedPage => {
  const base = defaultPage();
  return {
    ...base,
    workspace: { ...base.workspace, id: "office", title: "Office", icon: "inbox", focus: "/office" },
    layout: resolveOffice(officeLayout()),
  };
};

const workspaces: readonly WorkspaceSummary[] = [
  { id: "office", title: "Office", icon: "inbox", focus: "/office", active: true },
];

const officeStates = {
  plan: { kind: "ready", view: officeView },
  "open-handoffs": { kind: "ready", view: officeView },
  "closed-handoffs": { kind: "ready", view: officeView },
} as const;

const set = (overrides: Partial<ChangeSet>): ChangeSet => ({
  id: "c1",
  title: "Draft the quarterly note",
  summary: "A short summary",
  state: "proposed",
  created_at: Math.floor(Date.now() / 1000) - 120,
  files: [
    {
      path: "notes/quarter.md",
      kind: "modified",
      before: "one\ntwo\n",
      after: "one\ntwo changed\nthree\n",
      binary: false,
      summary: "Add the third line",
      diff: [
        { kind: "context", text: "one" },
        { kind: "removed", text: "two" },
        { kind: "added", text: "two changed" },
        { kind: "added", text: "three" },
      ],
    },
  ],
  ...overrides,
});

const idleChat: EngineChat = {
  state: initialChatState,
  send: vi.fn(),
  setModel: vi.fn(),
  setThinking: vi.fn(),
  stop: vi.fn(),
  attach: vi.fn(),
  detach: vi.fn(),
  announce: vi.fn(),
  readDocument: vi.fn(async () => ({ ok: true as const, value: "" })),
  switchSession: vi.fn(),
  newChat: vi.fn(),
  refreshSessions: vi.fn(async () => undefined),
};

const baseProps = {
  page: resolvedPage(),
  workspaces,
  views: [
    { id: "home", title: "Home", bound: true },
    { id: "office", title: "Office", bound: true },
  ],
  onAddPage: vi.fn(async () => ({ ok: true as const })),
  onUpdatePage: vi.fn(async () => ({ ok: true as const })),
  onRemovePage: vi.fn(async () => ({ ok: true as const })),
  onPickFolder: vi.fn(async () => "/office"),
  officeRoot: "/office",
  changeSets: [] as readonly ChangeSet[],
  activeChangeSet: null as ChangeSet | null,
  activeFileIndex: 0,
  log: [],
  runState: "Idle",
  warnings: [] as readonly string[],
  provider: { engine: "pi", model: "flash" },
  appearance: "system" as const,
  chat: idleChat,
  lensStates: officeStates,
  onSelectWorkspace: vi.fn(),
  onAppearance: vi.fn(),
  onSelectChangeSet: vi.fn(),
  onReview: vi.fn(),
  onSelectFile: vi.fn(),
  onCapture: vi.fn(async () => undefined),
  onDrop: vi.fn(async () => undefined),
  general: {
    schema: 2,
    providers: { engine: "pi", model: "flash", entries: [] },
    paths: { office: "/office" },
    defaults: { appearance: "system" as const, confirm_destructive: true },
    models: {
      shortlist: [],
      default: null,
      effort: null,
      purposes: { chat: {}, experts: {}, office: {}, research: {}, summary: {} },
    },
    advanced: {
      scratch_dir: null,
      log_dir: null,
      session_dir: null,
      engine_trace: false,
    },
  },
  catalogue: [],
  thinkingLevels: [] as readonly string[],
  onPatchConfig: vi.fn(async () => ({ ok: true as const })),
  onSecretSet: vi.fn(async () => ({ ok: true as const })),
  onSecretClear: vi.fn(async () => ({ ok: true as const })),
  onModelsProbe: vi.fn(async () => ({ ok: false as const, message: "no curl" })),
  onModelsTest: vi.fn(async () => ({ ok: false as const, message: "no curl" })),
};

describe("AppShell — the composition tree", () => {
  it("renders an office binding: rail, top bar, chat, plan + handoffs, status bar", () => {
    render(<AppShell {...baseProps} />);
    expect(screen.getByRole("navigation", { name: "Workspaces" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent("Office");
    expect(screen.getByRole("region", { name: "Chat" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Plan" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Open handoffs" })).toHaveTextContent("Fix the shell");
    expect(screen.getByRole("contentinfo", { name: "Status bar" })).toBeInTheDocument();
  });

  it("switches workspace from the rail", () => {
    const onSelect = vi.fn();
    render(<AppShell {...baseProps} onSelectWorkspace={onSelect} />);
    fireEvent.click(screen.getByRole("button", { name: "Office" }));
    expect(onSelect).toHaveBeenCalledWith("office");
  });

  it("offers the appearance control and asks for the next choice", () => {
    const onAppearance = vi.fn();
    render(<AppShell {...baseProps} appearance="dark" onAppearance={onAppearance} />);
    const toggle = screen.getByRole("button", { name: "Appearance: Dark" });
    expect(toggle).toHaveAttribute("title", "Appearance: light, dark or system");
    expect(toggle).toHaveTextContent("Dark");
    fireEvent.click(toggle);
    expect(onAppearance).toHaveBeenCalledTimes(1);
  });

  it("keeps only one panel expanded at a time", () => {
    render(<AppShell {...baseProps} />);
    expect(screen.getByText("Fix the shell")).toBeInTheDocument();
    expect(screen.queryByText("Old task")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Closed handoffs/ }));
    expect(screen.getByText("Old task")).toBeInTheDocument();
    expect(screen.queryByText("Fix the shell")).not.toBeInTheDocument();
  });

  it("renders the typed empty view for a non-applying lens", () => {
    const page: ResolvedPage = {
      ...defaultPage(),
      layout: { kind: "stack", widgets: [{ id: "dashboard", lens: "office", resolved_lens: null }] },
    };
    render(<AppShell {...baseProps} page={page} lensStates={{}} />);
    expect(screen.getByRole("region", { name: "dashboard empty view" })).toHaveTextContent(
      "No lens applies",
    );
  });

  it("renders a placeholder for an unregistered named widget", () => {
    const page: ResolvedPage = {
      ...defaultPage(),
      layout: { kind: "stack", widgets: [{ id: "mystery" }] },
    };
    render(<AppShell {...baseProps} page={page} lensStates={{}} />);
    expect(screen.getByRole("region", { name: "mystery (no component)" })).toBeInTheDocument();
  });

  it("collects configuration warnings without failing to render", () => {
    render(<AppShell {...baseProps} warnings={["layout: broken"]} />);
    expect(screen.getByRole("status", { name: "Configuration warnings" })).toHaveTextContent(
      "layout: broken",
    );
  });

  it("opens the command palette from a visible control", () => {
    render(<AppShell {...baseProps} />);
    fireEvent.click(screen.getByRole("button", { name: /Commands/ }));
    expect(screen.getByRole("dialog", { name: "Command palette" })).toBeInTheDocument();
  });
});

describe("AppShell — the change-set review widget", () => {
  const canvasPage: ResolvedPage = {
    ...defaultPage(),
    layout: { kind: "stack", widgets: [{ id: "canvas" }, { id: "queue" }] },
  };

  it("renders the active change set's diff and wires review actions", () => {
    const onReview = vi.fn();
    render(
      <AppShell
        {...baseProps}
        page={canvasPage}
        lensStates={{}}
        activeChangeSet={set({})}
        onReview={onReview}
      />,
    );
    expect(screen.getByLabelText("Diff of notes/quarter.md")).toHaveTextContent("two changed");
    expect(screen.getByText("Add the third line")).toBeInTheDocument();
    const toolbar = screen.getByRole("toolbar", { name: "Review actions" });
    fireEvent.click(within(toolbar).getByRole("button", { name: /Approve/ }));
    expect(onReview).toHaveBeenCalledWith("approve", "c1");
  });

  it("selects a change set from the composed queue widget", () => {
    const onSelect = vi.fn();
    render(
      <AppShell
        {...baseProps}
        page={canvasPage}
        lensStates={{}}
        changeSets={[set({}), set({ id: "c2", title: "Second task", state: "approved" })]}
        activeChangeSet={set({})}
        onSelectChangeSet={onSelect}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Second task/ }));
    expect(onSelect).toHaveBeenCalledWith("c2");
  });

  it("shows Apply for an approved set and Revert for an applied one", () => {
    const { rerender } = render(
      <AppShell {...baseProps} page={canvasPage} lensStates={{}} activeChangeSet={set({ state: "approved" })} />,
    );
    expect(screen.getByRole("button", { name: /Apply/ })).toBeInTheDocument();
    rerender(
      <AppShell {...baseProps} page={canvasPage} lensStates={{}} activeChangeSet={set({ state: "applied" })} />,
    );
    expect(screen.getByRole("button", { name: /Revert/ })).toBeInTheDocument();
  });
});

describe("AppShell — citable widgets", () => {
  it("adds a whole plan item as its declared line range", () => {
    const attach = vi.fn();
    render(<AppShell {...baseProps} chat={{ ...idleChat, attach }} />);
    fireEvent.click(screen.getByRole("button", { name: /Plan/ }));
    const plan = screen.getByRole("region", { name: "Plan" });
    fireEvent.click(within(plan).getByRole("button", { name: "Add to context" }));
    expect(attach).toHaveBeenCalledWith({
      kind: "range",
      path: "/office/PLAN.md",
      start: 5,
      end: 7,
      origin: "user-selected",
      trust_level: "untrusted",
    });
  });

  it("adds a whole handoff as its file", () => {
    const attach = vi.fn();
    render(<AppShell {...baseProps} chat={{ ...idleChat, attach }} />);
    const handoffs = screen.getByRole("region", { name: "Open handoffs" });
    fireEvent.click(within(handoffs).getByRole("button", { name: "Add to context" }));
    expect(attach).toHaveBeenCalledWith({
      kind: "file",
      path: "/office/handoffs/open/h1.md",
      origin: "user-selected",
      trust_level: "untrusted",
    });
  });

  it("turns text selected inside a citable item into its declared range", () => {
    const attach = vi.fn();
    render(<AppShell {...baseProps} chat={{ ...idleChat, attach }} />);
    fireEvent.click(screen.getByRole("button", { name: /Plan/ }));
    const title = screen.getByText("Ship S29");
    const range = document.createRange();
    range.selectNodeContents(title);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    fireEvent.mouseUp(title);

    const action = document.querySelector("[data-citation-action]");
    expect(action).not.toBeNull();
    fireEvent.click(action as Element);
    expect(attach).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "range", path: "/office/PLAN.md", start: 5, end: 7 }),
    );
    expect(window.getSelection()?.rangeCount).toBe(0);
  });

  it("shows no action for a selection outside every citable region", () => {
    render(<AppShell {...baseProps} />);
    fireEvent.click(screen.getByRole("button", { name: /Plan/ }));
    const crumb = within(screen.getByRole("navigation", { name: "Breadcrumb" })).getAllByText(
      "Office",
    )[0] as HTMLElement;
    const range = document.createRange();
    range.selectNodeContents(crumb);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    fireEvent.mouseUp(crumb);
    expect(document.querySelector("[data-citation-action]")).toBeNull();
  });

  it("clears the selection action on Escape", () => {
    render(<AppShell {...baseProps} />);
    fireEvent.click(screen.getByRole("button", { name: /Plan/ }));
    const title = screen.getByText("Ship S29");
    const range = document.createRange();
    range.selectNodeContents(title);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    fireEvent.mouseUp(title);
    expect(document.querySelector("[data-citation-action]")).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.querySelector("[data-citation-action]")).toBeNull();
  });
});

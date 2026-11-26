// The composition shell (S29).
//
// The core resolves `layout.json` into a tree (`rail` / `bar` / `split` /
// `stack`) of lens-widgets; this shell renders that tree **generically** — no
// hard-coded regions remain. `rail` is the workspace switcher, `bar` is chrome
// (top bar, status bar), `split` is a resizable row/column, `stack` is a widget
// column. Widgets are composed from a registry: a declared lens renders through
// `LensHost` (or a concrete lens panel), a widget without a lens is a named
// client component, and a declared lens that does not apply renders the typed
// empty view.
//
// The shell is presentational: data and actions arrive as props; all transport
// goes through `web/src/client/`. Input is pointer-agnostic — every action is a
// visible control reachable by a single click and by keyboard.

import { useState } from "react";

import {
  changeStateLabel,
  type Appearance,
  type ChangeKind,
  type ChangeSet,
  type ConfigPatch,
  type CoveClient,
  type GeneralConfig,
  type FileChange,
  type Handoff,
  type LogEntry,
  type OfficeLensPayload,
  type ResolvedNode,
  type ResolvedPage,
  type ResolvedWidget,
  type TodoItem,
  type ViewSummary,
  type WorkspaceSummary,
} from "../client";
import { Icon, type IconName } from "./icons";
import { AddToContextButton } from "../views/AddToContextButton";
import { citationAttributes, citationToItem, type Citation } from "../views/citation";
import { ChatHistoryWidget } from "../views/ChatHistoryWidget";
import { ChatWidget } from "../views/ChatWidget";
import { ContextStoreWidget } from "../views/ContextStoreWidget";
import { GlobalContextWidget } from "../views/GlobalContextWidget";
import type { EngineChat } from "../engine/useEngineSession";
import { effectiveFocus } from "./layout";
import type { LensState } from "../views/lens-state";
import { LensHost } from "../views/LensHost";
import { useSelectionCitation } from "./useSelectionCitation";
import {
  PageDialog,
  type PageActionResult,
  type PageDialogRequest,
  type PageDraft,
} from "./PageDialog";
import {
  ModelsDialog,
  type CatalogueModel,
  type ModelsTab,
  type ProbeOutcome,
  type TestOutcome,
} from "./ModelsDialog";

export type ReviewAction = "approve" | "reject" | "apply" | "revert";

export interface ShellProps {
  readonly page: ResolvedPage;
  readonly workspaces: readonly WorkspaceSummary[];
  /** The views a page can use (page manager picker). */
  readonly views: readonly ViewSummary[];
  /** Create a page; resolves to a typed error message for the dialog. */
  readonly onAddPage: (draft: PageDraft) => Promise<PageActionResult>;
  /** Rename, rebind or change the view of an existing page. */
  readonly onUpdatePage: (id: string, draft: PageDraft) => Promise<PageActionResult>;
  /** Remove a page (the core refuses `home` and the last page). */
  readonly onRemovePage: (id: string) => Promise<PageActionResult>;
  /** Ask the host for a directory; `null` means the user cancelled. */
  readonly onPickFolder: (start?: string) => Promise<string | null>;
  readonly officeRoot: string;
  readonly changeSets: readonly ChangeSet[];
  readonly activeChangeSet: ChangeSet | null;
  readonly activeFileIndex: number;
  readonly log: readonly LogEntry[];
  readonly runState: string;
  readonly warnings: readonly string[];
  readonly provider: { readonly engine?: string | null; readonly model?: string | null };
  /** The current light / dark / system appearance. */
  readonly appearance: Appearance;
  /** Cycle to the next appearance (light → dark → system). */
  readonly onAppearance: () => void;
  /** The live engine session behind the chat widget (S31). */
  readonly chat: EngineChat;
  /** The resolved general configuration — the Models surface edits it (S50). */
  readonly general: GeneralConfig | null;
  /** The engine's discovered model pool, offered when building the shortlist. */
  readonly catalogue: readonly CatalogueModel[];
  /** The thinking levels the engine advertises (the effort picker). */
  readonly thinkingLevels: readonly string[];
  /** Merge a partial config patch (the Models surface's write). */
  readonly onPatchConfig: (patch: ConfigPatch) => Promise<PageActionResult>;
  readonly onSecretSet: (provider: string, key: string) => Promise<PageActionResult>;
  readonly onSecretClear: (provider: string) => Promise<PageActionResult>;
  readonly onModelsProbe: (provider: string) => Promise<ProbeOutcome>;
  readonly onModelsTest: (provider: string) => Promise<TestOutcome>;
  /** The typed core client for widgets that load their own state. */
  readonly client?: CoveClient;
  /** Lens state per widget id (resolved pages only; widgets without a lens omitted). */
  readonly lensStates: Readonly<Record<string, LensState>>;
  readonly onSelectWorkspace: (id: string) => void;
  readonly onSelectChangeSet: (id: string) => void;
  readonly onReview: (action: ReviewAction, id: string) => void;
  readonly onSelectFile: (index: number) => void;
  readonly onCapture: (text: string) => Promise<void>;
}

interface WidgetContext extends ShellProps {
  readonly paletteOpen: boolean;
  readonly onOpenPalette: () => void;
  readonly onOpenAddPage: () => void;
  readonly onOpenEditPage: (workspace: WorkspaceSummary) => void;
  readonly onOpenRemovePage: (workspace: WorkspaceSummary) => void;
  /** Open Models & providers on a section. */
  readonly onOpenModels: (tab?: ModelsTab) => void;
}

/* ---------------------------------------------------------------- */
/* Helpers                                                           */
/* ---------------------------------------------------------------- */

const formatAge = (createdAt: number): string => {
  if (createdAt <= 0) return "unknown age";
  const seconds = Math.max(0, Math.floor(Date.now() / 1000) - createdAt);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86_400)}d ago`;
};

const pending = (set: ChangeSet): boolean =>
  set.state === "proposed" || set.state === "approved";

/** Preview the number of changed lines shown beside each file. */
const changeBadge = (file: FileChange): string => `${file.kind[0]?.toUpperCase() ?? "?"}`;

/** Map a workspace/tool icon key onto the shipped icon set, never failing. */
const iconName = (icon: string): IconName => {
  switch (icon) {
    case "inbox":
    case "workspace":
    case "search":
    case "queue":
    case "files":
    case "activity":
    case "settings":
    case "file":
      return icon;
    default:
      return "workspace";
  }
};

const intrinsicStyle = (node: ResolvedNode): React.CSSProperties => {
  switch (node.kind) {
    case "rail":
      return { flex: `0 0 ${node.size}px`, width: node.size };
    case "bar":
      return { flex: `0 0 ${node.size}px`, height: node.size };
    default:
      return {};
  }
};

/* ---------------------------------------------------------------- */
/* Chrome — rail, top bar, status bar                                */
/* ---------------------------------------------------------------- */

const Rail = ({
  workspaces,
  activeId,
  onSelect,
  onAdd,
  onEdit,
  onRemove,
}: {
  readonly workspaces: readonly WorkspaceSummary[];
  readonly activeId: string;
  readonly onSelect: (id: string) => void;
  readonly onAdd: () => void;
  readonly onEdit: (workspace: WorkspaceSummary) => void;
  readonly onRemove: (workspace: WorkspaceSummary) => void;
}) => {
  const [menuFor, setMenuFor] = useState<string | null>(null);
  return (
    <nav className="pane pane-rail" aria-label="Workspaces">
      {workspaces.map((workspace) => (
        <div key={workspace.id} className="rail-slot">
          <button
            type="button"
            className={`rail-item${workspace.id === activeId ? " is-active" : ""}`}
            aria-label={workspace.title}
            aria-current={workspace.id === activeId ? "true" : undefined}
            title={workspace.title}
            onClick={() => {
              setMenuFor(null);
              onSelect(workspace.id);
            }}
          >
            <Icon name={iconName(workspace.icon)} size={20} />
            <span className="rail-label">{workspace.title}</span>
          </button>
          <button
            type="button"
            className="rail-menu"
            aria-label={`Page actions: ${workspace.title}`}
            aria-haspopup="menu"
            aria-expanded={menuFor === workspace.id}
            title="Page actions"
            onClick={() =>
              setMenuFor((current) => (current === workspace.id ? null : workspace.id))
            }
          >
            ⋯
          </button>
          {menuFor === workspace.id ? (
            <div className="rail-menu-list" role="menu">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuFor(null);
                  onEdit(workspace);
                }}
              >
                Rename / change view
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={workspace.id === "home"}
                onClick={() => {
                  setMenuFor(null);
                  onRemove(workspace);
                }}
              >
                Remove
              </button>
            </div>
          ) : null}
        </div>
      ))}
      <button
        type="button"
        className="rail-add"
        aria-label="Add page"
        title="Add page"
        onClick={onAdd}
      >
        <Icon name="plus" size={16} />
      </button>
    </nav>
  );
};

const appearanceLabel = (appearance: Appearance): string => {
  switch (appearance) {
    case "light":
      return "Light";
    case "dark":
      return "Dark";
    case "system":
      return "System";
  }
};

const TopBar = ({ ctx }: { readonly ctx: WidgetContext }) => {
  const [capturing, setCapturing] = useState(false);
  const [captureText, setCaptureText] = useState("");
  const taskLabel = ctx.activeChangeSet?.title ?? ctx.page.workspace.title;
  return (
    <header className="pane pane-top-bar" aria-label="Top bar">
      <nav className="breadcrumb" aria-label="Breadcrumb">
        <span className="crumb">{ctx.page.workspace.title}</span>
        <span className="crumb-sep" aria-hidden="true">
          /
        </span>
        <span className="crumb crumb-current">{taskLabel}</span>
      </nav>
      <div className="top-actions">
        <button
          type="button"
          className="btn secondary models-open"
          onClick={() => ctx.onOpenModels("providers")}
          title="Models and providers — connections, the chat shortlist, effort and purposes"
        >
          <Icon name="settings" />
          <span>Models</span>
        </button>
        <button
          type="button"
          className="btn secondary appearance-toggle"
          onClick={ctx.onAppearance}
          aria-label={`Appearance: ${appearanceLabel(ctx.appearance)}`}
          title="Appearance: light, dark or system"
        >
          <Icon name="settings" />
          <span>{appearanceLabel(ctx.appearance)}</span>
        </button>
        <span className={`run-state run-${ctx.runState.toLowerCase().replace(/\s+/g, "-")}`}>
          <span className="dot" aria-hidden="true" />
          {ctx.runState}
        </span>
        <button
          type="button"
          className="btn secondary"
          onClick={() => setCapturing((v) => !v)}
          aria-expanded={capturing}
        >
          <Icon name="plus" /> <span>Capture</span>
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={ctx.onOpenPalette}
          aria-expanded={ctx.paletteOpen}
          aria-haspopup="dialog"
        >
          <Icon name="command" /> <span>Commands</span>
        </button>
      </div>
      {capturing ? (
        <form
          className="quick-capture"
          onSubmit={(event) => {
            event.preventDefault();
            const text = captureText.trim();
            if (text.length === 0) return;
            setCaptureText("");
            setCapturing(false);
            void ctx.onCapture(text);
          }}
        >
          <label className="sr-only" htmlFor="quick-capture">
            Quick capture
          </label>
          <input
            id="quick-capture"
            autoFocus
            value={captureText}
            onChange={(event) => setCaptureText(event.target.value)}
            placeholder="Capture a note into the office todo…"
          />
          <button type="submit" className="btn primary">
            Save
          </button>
        </form>
      ) : null}
    </header>
  );
};

const StatusBar = ({ ctx }: { readonly ctx: WidgetContext }) => (
  <footer className="pane status-bar" aria-label="Status bar">
    <span className="status-item">
      <span className="dot" aria-hidden="true" /> Online
    </span>
    <span className="status-item">
      Agent: {ctx.provider.engine ?? "none"} · {ctx.provider.model ?? "default"}
    </span>
    <span className="status-item status-run">{ctx.runState}</span>
  </footer>
);

const BarView = ({ bar, ctx }: { readonly bar: ResolvedNode & { kind: "bar" }; readonly ctx: WidgetContext }) => (
  <div className={`bar bar-${bar.id}`}>
    {bar.id === "top-bar" ? <TopBar ctx={ctx} /> : null}
    {bar.id === "status-bar" ? <StatusBar ctx={ctx} /> : null}
    {bar.widgets.length > 0 ? (
      <div className="bar-widgets">
        {bar.widgets.map((widget) => (
          <WidgetView
            key={widget.id}
            widget={widget}
            ctx={ctx}
            expandedPanel={null}
            onTogglePanel={() => undefined}
          />
        ))}
      </div>
    ) : null}
  </div>
);

/* ---------------------------------------------------------------- */
/* Widgets                                                           */
/* ---------------------------------------------------------------- */

const WidgetFrame = ({
  title,
  count,
  children,
}: {
  readonly title: string;
  readonly count?: number;
  readonly children: React.ReactNode;
}) => (
  <section className="widget" aria-label={title}>
    <header className="widget-head">
      <h2>{title}</h2>
      {count === undefined ? null : <span className="panel-count">{count}</span>}
    </header>
    <div className="panel-body">{children}</div>
  </section>
);

const Panel = ({
  id,
  title,
  count,
  expanded,
  onToggle,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly count: number;
  readonly expanded: boolean;
  readonly onToggle: (id: string) => void;
  readonly children: React.ReactNode;
}) => (
  <section className={`widget panel${expanded ? " is-expanded" : ""}`} aria-label={title}>
    <button
      type="button"
      className="widget-head panel-head"
      onClick={() => onToggle(id)}
      aria-expanded={expanded}
      aria-controls={`panel-${id}`}
    >
      <h2>{title}</h2>
      <span className="panel-count">{count}</span>
      <Icon name={expanded ? "chevron-down" : "chevron-up"} />
    </button>
    {expanded ? (
      <div className="panel-body" id={`panel-${id}`}>
        {children}
      </div>
    ) : null}
  </section>
);

const TodoWidget = ({
  items,
  loading,
  onAttach,
}: {
  readonly items: readonly TodoItem[];
  readonly loading: boolean;
  readonly onAttach: (item: import("../client").ContextItem) => void;
}) => (
  <section className="widget todo-widget" aria-label="Todo">
    <header className="widget-head">
      <h2>Todo</h2>
      <span className="panel-count">{items.length}</span>
    </header>
    <div className="panel-body">
      {loading ? (
        <p className="state loading" role="status">
          Loading…
        </p>
      ) : items.length === 0 ? (
        <p className="state empty">Nothing in the drop zone.</p>
      ) : (
        <ul className="item-list">
          {items.map((item) => {
            const label = item.title ?? item.name;
            const citation: Citation = { kind: "file", path: item.path, label };
            return (
              <li key={item.path} className="item-row citable-row" {...citationAttributes(citation)}>
                <span className="item-title">{label}</span>
                <AddToContextButton citation={citation} onAttach={onAttach} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  </section>
);

const PlanWidget = ({
  payload,
  loading,
  expanded,
  onToggle,
  onAttach,
}: {
  readonly payload: OfficeLensPayload | null;
  readonly loading: boolean;
  readonly expanded: boolean;
  readonly onToggle: (id: string) => void;
  readonly onAttach: (item: import("../client").ContextItem) => void;
}) => {
  const sections = payload?.plan?.sections ?? [];
  const planPath =
    payload?.plan?.path ??
    (payload?.root === undefined ? undefined : `${payload.root.replace(/[\\/]$/, "")}/PLAN.md`);
  const citationOf = (item: { readonly what: string; readonly line_start?: number; readonly line_end?: number }): Citation | null => {
    if (planPath === undefined) return null;
    if (item.line_start !== undefined && item.line_end !== undefined) {
      return {
        kind: "range",
        path: planPath,
        start: item.line_start,
        end: item.line_end,
        label: item.what,
      };
    }
    return { kind: "file", path: planPath, label: item.what };
  };
  return (
    <Panel id="plan" title="Plan" count={sections.length} expanded={expanded} onToggle={onToggle}>
      {loading ? (
        <p className="state loading" role="status">
          Loading…
        </p>
      ) : sections.length === 0 ? (
        <p className="state empty">No plan items.</p>
      ) : (
        sections.map((section, index) => (
          <section key={`${section.title}-${index}`} className="plan-section">
            <h3>
              {section.title}
              {section.active ? <span className="badge">now</span> : null}
            </h3>
            <ul className="item-list">
              {section.items.map((item, itemIndex) => {
                const citation = citationOf(item);
                return (
                  <li
                    key={`${item.what}-${itemIndex}`}
                    className="item-row citable-row"
                    {...(citation === null ? {} : citationAttributes(citation))}
                  >
                    <span className="item-title">{item.what}</span>
                    {item.next_action !== undefined && item.next_action !== null ? (
                      <span className="next"> → {item.next_action}</span>
                    ) : null}
                    {citation === null ? null : (
                      <AddToContextButton citation={citation} onAttach={onAttach} />
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </Panel>
  );
};

const HandoffsWidget = ({
  payload,
  filter,
  loading,
  expanded,
  onToggle,
  onAttach,
}: {
  readonly payload: OfficeLensPayload | null;
  readonly filter: "open" | "done";
  readonly loading: boolean;
  readonly expanded: boolean;
  readonly onToggle: (id: string) => void;
  readonly onAttach: (item: import("../client").ContextItem) => void;
}) => {
  const all: readonly Handoff[] = payload?.handoffs ?? [];
  const items = all.filter((handoff) => handoff.status === filter);
  const id = filter === "done" ? "closed-handoffs" : "open-handoffs";
  const title = filter === "done" ? "Closed handoffs" : "Open handoffs";
  return (
    <Panel id={id} title={title} count={items.length} expanded={expanded} onToggle={onToggle}>
      {loading ? (
        <p className="state loading" role="status">
          Loading…
        </p>
      ) : items.length === 0 ? (
        <p className="state empty">No {filter === "done" ? "closed" : "open"} handoffs.</p>
      ) : (
        <ul className="item-list">
          {items.map((handoff) => {
            const citation: Citation = {
              kind: "file",
              path: handoff.path,
              label: handoff.title,
            };
            return (
              <li
                key={handoff.stem}
                className="item-row handoff-row citable-row"
                {...citationAttributes(citation)}
              >
                <span className="item-title">{handoff.title}</span>
                <span className="item-meta">
                  {handoff.model ?? "—"}
                  {handoff.date === undefined || handoff.date === null ? "" : ` · ${handoff.date}`}
                </span>
                <AddToContextButton citation={citation} onAttach={onAttach} />
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
};

const fileKindLabel = (kind: ChangeKind): string =>
  kind === "created" ? "new file" : kind === "deleted" ? "deleted" : "modified";

const DiffView = ({ file }: { readonly file: FileChange }) => {
  if (file.binary) {
    return <p className="state degraded">Binary file — not shown as a text diff.</p>;
  }
  const lines = file.diff ?? [];
  return (
    <pre className="diff mono" aria-label={`Diff of ${file.path}`}>
      {lines.map((line, index) => (
        <div key={index} className={`diff-line diff-${line.kind}`}>
          <span className="diff-gutter" aria-hidden="true">
            {line.kind === "added" ? "+" : line.kind === "removed" ? "-" : " "}
          </span>
          <span className="diff-text">{line.text.length === 0 ? "\u00a0" : line.text}</span>
        </div>
      ))}
    </pre>
  );
};

const CanvasWidget = ({ ctx }: { readonly ctx: WidgetContext }) => {
  const active = ctx.activeChangeSet;
  if (active === null) {
    return (
      <WidgetFrame title="Canvas">
        <p className="state empty">No active change set.</p>
      </WidgetFrame>
    );
  }
  const file = active.files[ctx.activeFileIndex] ?? active.files[0] ?? null;
  const actions: readonly {
    readonly id: ReviewAction;
    readonly label: string;
    readonly icon: "check" | "close" | "apply" | "revert";
  }[] = [
    ...(active.state === "proposed"
      ? ([
          { id: "approve", label: "Approve", icon: "check" },
          { id: "reject", label: "Reject", icon: "close" },
        ] as const)
      : []),
    ...(active.state === "approved" ? ([{ id: "apply", label: "Apply", icon: "apply" }] as const) : []),
    ...(active.state === "applied" ? ([{ id: "revert", label: "Revert", icon: "revert" }] as const) : []),
  ];
  return (
    <main className="widget canvas-widget" aria-label="Main canvas">
      <header className="canvas-head">
        <div>
          <h2>{active.title}</h2>
          <p className="canvas-summary">{active.summary}</p>
        </div>
        <span className={`state-pill status-${active.state}`}>{changeStateLabel(active.state)}</span>
      </header>
      <div className="review-actions" role="toolbar" aria-label="Review actions">
        {actions.map((action) => (
          <button
            key={action.id}
            type="button"
            className={`btn review-${action.id}`}
            onClick={() => ctx.onReview(action.id, active.id)}
          >
            <Icon name={action.icon} /> <span>{action.label}</span>
          </button>
        ))}
      </div>
      <div className="canvas-body">
        <nav className="manifest" aria-label="Changed files">
          <h3>Change set</h3>
          <ul>
            {active.files.map((f, index) => (
              <li key={f.path}>
                <button
                  type="button"
                  className={`manifest-row${index === ctx.activeFileIndex ? " is-selected" : ""}`}
                  onClick={() => ctx.onSelectFile(index)}
                  aria-current={index === ctx.activeFileIndex ? "true" : undefined}
                >
                  <span className={`change-kind change-${f.kind}`} aria-label={fileKindLabel(f.kind)}>
                    {changeBadge(f)}
                  </span>
                  <span className="manifest-path mono">{f.path}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <section className="diff-pane" aria-label="Change set diff">
          {file === null ? (
            <p className="state empty">This change set has no files.</p>
          ) : (
            <>
              <header className="diff-head">
                <span className="mono diff-path">{file.path}</span>
                <span className="muted">{fileKindLabel(file.kind)}</span>
                {file.summary !== undefined && file.summary !== null ? (
                  <span className="diff-intent">{file.summary}</span>
                ) : null}
              </header>
              <DiffView file={file} />
            </>
          )}
        </section>
      </div>
    </main>
  );
};

const QueueWidget = ({ ctx }: { readonly ctx: WidgetContext }) => {
  const proposed = ctx.changeSets.filter((set) => set.state === "proposed").length;
  const approved = ctx.changeSets.filter((set) => set.state === "approved").length;
  return (
    <aside className="widget queue-widget" aria-label="Work queue">
      <div className="widget-head">
        <h2>Work queue</h2>
      </div>
      <div className="queue-summary" aria-label="Queue summary">
        <span className="chip">
          <span className="chip-count">{ctx.changeSets.filter(pending).length}</span>
          waiting
        </span>
        <span className="chip">
          <span className="chip-count">{proposed}</span>
          proposed
        </span>
        <span className="chip">
          <span className="chip-count">{approved}</span>
          ready
        </span>
      </div>
      {ctx.changeSets.length === 0 ? (
        <p className="state empty">Nothing waiting. Captured work appears here.</p>
      ) : (
        <ul className="queue-list">
          {ctx.changeSets.map((set) => (
            <li key={set.id}>
              <button
                type="button"
                className={`queue-row${set.id === ctx.activeChangeSet?.id ? " is-selected" : ""}`}
                onClick={() => ctx.onSelectChangeSet(set.id)}
                aria-current={set.id === ctx.activeChangeSet?.id ? "true" : undefined}
              >
                <span className={`status-dot status-${set.state}`} aria-hidden="true" />
                <span className="queue-row-body">
                  <span className="queue-title">{set.title}</span>
                  <span className="queue-meta">
                    {changeStateLabel(set.state)} · {set.files.length} file
                    {set.files.length === 1 ? "" : "s"} · {formatAge(set.created_at)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
};

const LogWidget = ({ ctx }: { readonly ctx: WidgetContext }) => {
  const [expanded, setExpanded] = useState(false);
  return (
    <section className={`widget log-widget${expanded ? " is-expanded" : ""}`} aria-label="Activity">
      <button
        type="button"
        className="widget-head panel-head"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <h2>Activity</h2>
        <span className="panel-count">{ctx.log.length}</span>
        <Icon name={expanded ? "chevron-down" : "chevron-up"} />
      </button>
      <ul className="timeline-list">
        {ctx.log.length === 0 ? (
          <li className="muted">No activity recorded yet.</li>
        ) : (
          ctx.log.slice(0, expanded ? 50 : 4).map((entry) => {
            const text = `[${entry.level}] ${entry.title}${entry.body ? ` — ${entry.body}` : ""}`;
            const citation: Citation = { kind: "note", text, label: entry.title };
            return (
              <li
                key={entry.id}
                className={`timeline-item level-${entry.level} citable-row`}
                {...citationAttributes(citation)}
              >
                <span className={`level-dot level-${entry.level}`} aria-hidden="true" />
                <span className="timeline-title">{entry.title}</span>
                <span className="timeline-at">{formatAge(entry.at)}</span>
                <AddToContextButton citation={citation} onAttach={ctx.chat.attach} />
              </li>
            );
          })
        )}
      </ul>
    </section>
  );
};

const EmptyLensWidget = ({
  widget,
  focus,
}: {
  readonly widget: ResolvedWidget;
  readonly focus: string;
}) => (
  <section className="widget empty-widget" aria-label={`${widget.id} empty view`}>
    <header className="widget-head">
      <h2>{widget.id}</h2>
    </header>
    <p className="state empty">No lens applies to {focus}.</p>
  </section>
);

const EmptyWidget = ({ id }: { readonly id: string }) => (
  <section className="widget empty-widget" aria-label={`${id} (no component)`}>
    <header className="widget-head">
      <h2>{id}</h2>
    </header>
    <p className="state empty">No component is registered for “{id}”.</p>
  </section>
);

const OfficeWidget = ({
  widget,
  state,
  expanded,
  onToggle,
  onAttach,
}: {
  readonly widget: ResolvedWidget;
  readonly state: LensState | undefined;
  readonly expanded: boolean;
  readonly onToggle: (id: string) => void;
  readonly onAttach: (item: import("../client").ContextItem) => void;
}) => {
  const loading = state === undefined || state.kind === "loading";
  const payload: OfficeLensPayload | null =
    state !== undefined && state.kind === "ready"
      ? (state.view.data as OfficeLensPayload)
      : null;
  if (widget.id.includes("todo"))
    return <TodoWidget items={payload?.todo ?? []} loading={loading} onAttach={onAttach} />;
  if (widget.id.includes("plan")) {
    return (
      <PlanWidget
        payload={payload}
        loading={loading}
        expanded={expanded}
        onToggle={onToggle}
        onAttach={onAttach}
      />
    );
  }
  if (widget.id.includes("handoff")) {
    return (
      <HandoffsWidget
        payload={payload}
        filter={widget.id.includes("closed") ? "done" : "open"}
        loading={loading}
        expanded={expanded}
        onToggle={onToggle}
        onAttach={onAttach}
      />
    );
  }
  return state === undefined ? (
    <WidgetFrame title={widget.id}>
      <p className="state loading" role="status">
        Loading…
      </p>
    </WidgetFrame>
  ) : (
    <LensHost state={state} />
  );
};

const LensWidget = ({ widget, state }: { readonly widget: ResolvedWidget; readonly state: LensState | undefined }) => (
  <section className="widget lens-widget" aria-label={widget.id}>
    {state === undefined ? (
      <p className="state loading" role="status">
        Loading {widget.id}…
      </p>
    ) : (
      <LensHost state={state} />
    )}
  </section>
);

const WidgetView = ({
  widget,
  ctx,
  expandedPanel,
  onTogglePanel,
}: {
  readonly widget: ResolvedWidget;
  readonly ctx: WidgetContext;
  readonly expandedPanel: string | null;
  readonly onTogglePanel: (id: string) => void;
}) => {
  // A declared lens the core resolved to nothing → the typed empty view.
  if (widget.lens !== undefined && widget.lens !== null && widget.resolved_lens === null) {
    return <EmptyLensWidget widget={widget} focus={effectiveFocus(widget, ctx.page)} />;
  }
  // A lens widget: a concrete office panel, else the generic lens host.
  if (widget.lens !== undefined && widget.lens !== null) {
    const state = ctx.lensStates[widget.id];
    if (widget.resolved_lens === "office") {
      return (
        <OfficeWidget
          widget={widget}
          state={state}
          expanded={expandedPanel === widget.id}
          onToggle={onTogglePanel}
          onAttach={ctx.chat.attach}
        />
      );
    }
    return <LensWidget widget={widget} state={state} />;
  }
  // A named client component.
  switch (widget.id) {
    case "chat":
      return (
        <ChatWidget
          chat={ctx.chat}
          models={ctx.general?.models}
          onConfigureModels={() => ctx.onOpenModels("chat")}
        />
      );
    case "global-context":
      return <GlobalContextWidget client={ctx.client} chat={ctx.chat} />;
    case "context-store":
      return <ContextStoreWidget client={ctx.client} chat={ctx.chat} />;
    case "chat-history":
      return <ChatHistoryWidget chat={ctx.chat} />;
    case "canvas":
      return <CanvasWidget ctx={ctx} />;
    case "queue":
      return <QueueWidget ctx={ctx} />;
    case "log":
    case "activity":
      return <LogWidget ctx={ctx} />;
    default:
      return <EmptyWidget id={widget.id} />;
  }
};

/* ---------------------------------------------------------------- */
/* The generic tree renderer                                         */
/* ---------------------------------------------------------------- */

const StackView = ({ widgets, ctx }: { readonly widgets: readonly ResolvedWidget[]; readonly ctx: WidgetContext }) => {
  // One panel expanded at a time; OPEN handoffs is the Office default (S29).
  const [expanded, setExpanded] = useState<string | null>("open-handoffs");
  const toggle = (id: string): void => setExpanded((current) => (current === id ? null : id));
  return (
    <div className="stack">
      {widgets.map((widget) => (
        <WidgetView
          key={widget.id}
          widget={widget}
          ctx={ctx}
          expandedPanel={expanded}
          onTogglePanel={toggle}
        />
      ))}
    </div>
  );
};

const NodeView = ({ node, ctx }: { readonly node: ResolvedNode; readonly ctx: WidgetContext }) => {
  switch (node.kind) {
    case "rail":
      return (
        <Rail
          workspaces={ctx.workspaces}
          activeId={ctx.page.workspace.id}
          onSelect={ctx.onSelectWorkspace}
          onAdd={ctx.onOpenAddPage}
          onEdit={ctx.onOpenEditPage}
          onRemove={ctx.onOpenRemovePage}
        />
      );
    case "bar":
      return <BarView bar={node} ctx={ctx} />;
    case "stack":
      return <StackView widgets={node.widgets} ctx={ctx} />;
    case "split":
      return (
        <div className={`split split-${node.direction}`}>
          {node.children.map((child, index) => (
            <div
              key={index}
              className="split-child"
              style={
                child.weight > 0
                  ? { flex: child.weight, minWidth: 0, minHeight: 0 }
                  : intrinsicStyle(child.node)
              }
            >
              <NodeView node={child.node} ctx={ctx} />
            </div>
          ))}
        </div>
      );
  }
};

/* ---------------------------------------------------------------- */
/* The shell                                                         */
/* ---------------------------------------------------------------- */

const CommandPalette = ({ onClose }: { readonly onClose: () => void }) => {
  const commands = [
    "Focus the work queue",
    "Open the activity log",
    "Reset the layout to the default",
  ];
  return (
    <div className="palette-scrim" role="presentation" onClick={onClose}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      >
        <div className="palette-head">
          <Icon name="search" />
          <input autoFocus aria-label="Search commands" placeholder="Type a command…" />
          <button type="button" className="btn icon" onClick={onClose} aria-label="Close command palette">
            <Icon name="close" />
          </button>
        </div>
        <ul className="palette-list">
          {commands.map((command) => (
            <li key={command}>
              <button type="button" className="palette-item" onClick={onClose}>
                {command}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

export const AppShell = (props: ShellProps) => {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [dialog, setDialog] = useState<PageDialogRequest | null>(null);
  // Models & providers (S50): a modal over the shell, opened from the top bar
  // and from the chat's model control.
  const [modelsTab, setModelsTab] = useState<ModelsTab | null>(null);
  const selection = useSelectionCitation((citation) => props.chat.attach(citationToItem(citation)));
  const ctx: WidgetContext = {
    ...props,
    paletteOpen,
    onOpenPalette: () => setPaletteOpen(true),
    onOpenAddPage: () => setDialog({ mode: "add" }),
    onOpenEditPage: (workspace) => setDialog({ mode: "edit", workspace }),
    onOpenRemovePage: (workspace) => setDialog({ mode: "remove", workspace }),
    onOpenModels: (tab) => setModelsTab(tab ?? "providers"),
  };
  return (
    <div className="shell" data-workspace={props.page.workspace.id}>
      <NodeView node={props.page.layout} ctx={ctx} />
      {selection.pending === null ? null : (
        <button
          type="button"
          className="btn primary citation-action"
          data-citation-action="true"
          style={{ left: selection.pending.left, top: selection.pending.top }}
          aria-label="Add to context"
          onClick={selection.attach}
        >
          <Icon name="plus" size={12} /> <span>Add to context</span>
        </button>
      )}
      {props.warnings.length > 0 ? (
        <div className="config-warnings" role="status" aria-label="Configuration warnings">
          {props.warnings.map((warning) => (
            <p key={warning} className="state degraded">
              {warning}
            </p>
          ))}
        </div>
      ) : null}
      {paletteOpen ? <CommandPalette onClose={() => setPaletteOpen(false)} /> : null}
      {modelsTab === null || props.general === null ? null : (
        <ModelsDialog
          general={props.general}
          catalogue={props.catalogue}
          thinkingLevels={props.thinkingLevels}
          initialTab={modelsTab}
          onPatch={props.onPatchConfig}
          onSecretSet={props.onSecretSet}
          onSecretClear={props.onSecretClear}
          onProbe={props.onModelsProbe}
          onTest={props.onModelsTest}
          onClose={() => setModelsTab(null)}
        />
      )}
      {dialog === null ? null : (
        <PageDialog
          request={dialog}
          views={props.views}
          onSave={(draft, id) =>
            id === undefined ? props.onAddPage(draft) : props.onUpdatePage(id, draft)
          }
          onRemove={props.onRemovePage}
          onPickFolder={props.onPickFolder}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
};

// The fixture transport — a `Transport` that answers the protocol from canned
// data, with no `cove-core` and no Tauri.
//
// Purpose: run the frontend standalone (`pnpm web:dev`) so appearance and
// component work is exercised without a Rust build or an engine. It keeps the
// layering honest — the UI must render from protocol values alone, which is what
// makes the eventual `ui-runtime-web` swap a config/interpreter change.
//
// Selected by the app wiring (`?fixtures` / `VITE_COVE_FIXTURES`); the fixture
// *data* is built there (web/src/dev/fixtures.ts) and this adapter depends on
// `./protocol` only — never on the shell.

import type {
  ChangeSet,
  Command,
  ConfigReport,
  ContextExplanation,
  LensView,
  LogEntry,
  Output,
  ResolvedPage,
  ResolvedWorkspace,
  ViewSummary,
  WorkspaceSummary,
} from "./protocol";
import { LENS_VIEW_SCHEMA, LENS_VIEW_VERSION } from "./protocol";
import { err, ok, type Result } from "./result";
import type { Transport, Unsubscribe } from "./transport";

/** The data the fixture transport serves. */
export interface FixtureSet {
  readonly config: ConfigReport;
  readonly page: ResolvedPage;
  readonly workspaces?: readonly WorkspaceSummary[];
  /** Views a page can use; the default is empty. */
  readonly availableViews?: readonly ViewSummary[];
  /** Lens views keyed by `lens`, or by `<focus>\0<lens>` for a focus override. */
  readonly views?: Readonly<Record<string, LensView>>;
  readonly changes?: readonly ChangeSet[];
  readonly log?: readonly LogEntry[];
  /** Workspace context blocks; the default is an empty (cold-start) list. */
  readonly context?: ContextExplanation;
  /** Global context served by `global-context` (empty by default). */
  readonly globalContext?: {
    readonly path: string;
    readonly text: string;
    readonly bytes: number;
    readonly enabled: boolean;
  };
  /** Context-store items served by `context-store-list`. */
  readonly contextStore?: readonly import("./protocol").StoredContextItem[];
  /** Readable preview documents keyed by path. */
  readonly files?: Readonly<Record<string, string>>;
}

const focusKey = (focus: string, lens: string | null): string => `${focus}\u0000${lens ?? ""}`;

/** The typed empty view — the honest answer when no fixture applies. */
const emptyView = (focus: string): LensView => ({
  schema: LENS_VIEW_SCHEMA,
  version: LENS_VIEW_VERSION,
  lens: null,
  lens_version: 0,
  focus,
  data: null,
});

const fixtureAnswer = (prompt: string) => ({
  output: "answer" as const,
  data: {
    prompt,
    response: "Fixture transport — no engine is attached to this build.",
    accounting: {
      estimated_context_tokens: 0,
      estimated: true,
      context: { blocks: [], total_tokens: 0, estimated: true },
    },
  },
});

export const createFixtureTransport = (fixtures: FixtureSet): Transport & {
  pickFolder(start?: string | null): Promise<Result<string | null>>;
} => {
  const views = fixtures.views ?? {};
  let layout = fixtures.config.layout;
  let viewList: ViewSummary[] = (fixtures.availableViews ?? []).map((view) => ({ ...view }));
  const slug = (title: string): string =>
    title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "page";
  const markBound = (view: string | null | undefined): void => {
    if (!view) return;
    viewList = viewList.map((entry) =>
      entry.id === view ? { ...entry, bound: true } : entry,
    );
  };
  // The Models surface's writes land here so the fixture walkthrough is real:
  // a patch is deep-merged into the served general config, exactly as the core
  // merges it into `config.json`.
  let general = fixtures.config.general;
  const mergePatch = (target: unknown, patch: unknown): unknown => {
    if (
      typeof target !== "object" ||
      target === null ||
      typeof patch !== "object" ||
      patch === null ||
      Array.isArray(patch)
    ) {
      return patch;
    }
    const out: Record<string, unknown> = { ...(target as Record<string, unknown>) };
    for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
      if (value === null) {
        delete out[key];
      } else {
        out[key] = mergePatch(out[key], value);
      }
    }
    return out;
  };
  const configReport = (): ConfigReport => ({ ...fixtures.config, general, layout });
  const page = (workspace: ResolvedWorkspace): ResolvedPage => ({
    workspace: {
      id: workspace.id,
      title: workspace.title,
      icon: workspace.icon,
      focus: workspace.focus ?? "",
      view: workspace.view ?? null,
      active: workspace.id === layout.active,
    },
    layout: workspace.layout,
    warnings: [],
  });
  return {
    kind: "fixtures",

    async call(_officeRoot: string, command: Command): Promise<Result<Output>> {
      switch (command.command) {
        case "config":
          return ok({ output: "config", data: configReport() });
        case "set-appearance":
          return ok({
            output: "config",
            data: {
              ...configReport(),
              general: {
                ...fixtures.config.general,
                defaults: {
                  ...fixtures.config.general.defaults,
                  appearance: command.appearance,
                },
              },
            },
          });
        case "set-model":
          return ok({
            output: "config",
            data: {
              ...configReport(),
              general: {
                ...fixtures.config.general,
                providers: {
                  ...fixtures.config.general.providers,
                  model:
                    command.provider === undefined || command.provider === null
                      ? command.model
                      : `${command.provider}/${command.model}`,
                },
              },
            },
          });
        case "workspaces":
          return ok({
            output: "workspaces",
            data:
              fixtures.workspaces ??
              layout.workspaces.map((workspace) => ({
                id: workspace.id,
                title: workspace.title,
                icon: workspace.icon,
                focus: workspace.focus ?? "",
                view: workspace.view ?? null,
                active: workspace.id === layout.active,
              })),
          });
        case "views":
          return ok({ output: "views", data: viewList });
        case "binding-add": {
          const id = command.id?.trim() || slug(command.title);
          if (layout.workspaces.some((workspace) => workspace.id === id)) {
            return err("core", `a page with id '${id}' already exists`);
          }
          const added: ResolvedWorkspace = {
            id,
            title: command.title,
            icon: command.icon ?? "folder",
            focus: command.dir,
            view: command.view,
            layout: fixtures.page.layout,
          };
          layout = { ...layout, workspaces: [...layout.workspaces, added] };
          markBound(command.view);
          return ok({ output: "config", data: configReport() });
        }
        case "binding-update": {
          const workspace = layout.workspaces.find((entry) => entry.id === command.id);
          if (workspace === undefined) {
            return err("core", `unknown page '${command.id}'`);
          }
          const updated: ResolvedWorkspace = {
            ...workspace,
            title: command.title ?? workspace.title,
            icon: command.icon ?? workspace.icon,
            focus: command.dir ?? workspace.focus,
            view: command.view ?? workspace.view,
          };
          layout = {
            ...layout,
            workspaces: layout.workspaces.map((entry) =>
              entry.id === command.id ? updated : entry,
            ),
          };
          markBound(command.view);
          return ok({ output: "config", data: configReport() });
        }
        case "binding-remove": {
          if (command.id === "home") {
            return err("core", "the home page cannot be removed");
          }
          if (layout.workspaces.length <= 1) {
            return err("core", "the last page cannot be removed");
          }
          const remaining = layout.workspaces.filter((entry) => entry.id !== command.id);
          const active = remaining.some((entry) => entry.id === layout.active)
            ? layout.active
            : remaining.some((entry) => entry.id === "home")
              ? "home"
              : (remaining[0]?.id ?? "home");
          layout = { ...layout, active, workspaces: remaining };
          return ok({ output: "config", data: configReport() });
        }
        case "layout": {
          const selected =
            layout.workspaces.find(
              (entry) => entry.id === (command.workspace ?? layout.active),
            ) ?? layout.workspaces[0];
          return ok({
            output: "layout",
            data: selected === undefined ? fixtures.page : page(selected),
          });
        }
        case "lens-render": {
          const lens = command.lens ?? null;
          const view =
            views[focusKey(command.focus, lens)] ??
            (lens === null ? undefined : views[lens]) ??
            emptyView(command.focus);
          return ok({ output: "rendered", data: view });
        }
        case "context-explain":
          return ok({
            output: "context-explanation",
            data:
              fixtures.context ?? {
                blocks: [],
                total_tokens: 0,
                estimated: true,
              },
          });
        case "read": {
          const text = fixtures.files?.[command.file];
          return text === undefined
            ? err("core", `no fixture document at '${command.file}'`)
            : ok({ output: "text", data: text });
        }
        case "chat-dir":
          return ok({ output: "text", data: "/data/cove/chat" });
        case "global-context":
        case "global-context-set":
          return ok({
            output: "global-context",
            data:
              command.command === "global-context-set"
                ? {
                    path: fixtures.globalContext?.path ?? "/data/cove/context/global.md",
                    text: command.text,
                    bytes: command.text.length,
                    enabled: command.text.trim().length > 0,
                  }
                : (fixtures.globalContext ?? {
                    path: "/data/cove/context/global.md",
                    text: "",
                    bytes: 0,
                    enabled: false,
                  }),
          });
        case "context-store-list":
          return ok({ output: "context-store", data: fixtures.contextStore ?? [] });
        case "context-store-add":
          return ok({
            output: "context-store-item",
            data: {
              id: "store_fixture",
              title: command.item.title ?? "Fixture item",
              kind: command.item.kind,
              path: command.item.path ?? null,
              start: command.item.start ?? null,
              end: command.item.end ?? null,
              text: command.item.text ?? null,
              created: 0,
            },
          });
        case "context-store-remove":
          return ok({ output: "context-store", data: [] });
        case "config-set":
          general = mergePatch(general, command.patch) as ConfigReport["general"];
          return ok({ output: "config", data: configReport() });
        case "secret-set":
          return ok({
            output: "secret",
            data: { provider: command.provider, configured: true, source: "file", reference: null },
          });
        case "secret-clear":
          return ok({
            output: "secret",
            data: { provider: command.provider, configured: false, source: null, reference: null },
          });
        case "models-probe":
          // A fixture endpoint: enough to walk the surface (add → shortlist → pick).
          return ok({
            output: "models",
            data: {
              provider: command.provider,
              ok: true,
              models: [
                { id: "qwen3-8b", label: "Qwen 3 8B" },
                { id: "qwen3-32b", label: "Qwen 3 32B" },
              ],
              http_status: 200,
              key_source: null,
              transport: "fixture",
              error: null,
            },
          });
        case "models-test":
          return ok({
            output: "connection",
            data: {
              provider: command.provider,
              ok: true,
              message: "Reachable — 2 models in 1 ms",
              key_source: null,
              model_count: 2,
              http_status: 200,
            },
          });
        case "changes-list":
          return ok({ output: "changes", data: fixtures.changes ?? [] });
        case "log":
          return ok({ output: "log", data: fixtures.log ?? [] });
        case "ask":
        case "ask-with-context":
          return ok(fixtureAnswer(command.prompt));
        case "todo-new":
          return ok({ output: "written", data: `fixtures/todo/${command.name}.md` });
        default:
          return err(
            "core",
            `the fixture transport does not implement '${command.command}'`,
          );
      }
    },

    async subscribe(): Promise<Result<Unsubscribe>> {
      return err("unsupported", "the fixture transport does not stream engine events");
    },

    async pickFolder(): Promise<Result<string | null>> {
      return ok("/home/owner/projects");
    },
  };
};

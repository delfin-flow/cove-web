// The core client: a thin, typed facade over a `Transport`.
//
// Views and components depend on this, never on a concrete adapter. Every
// method returns a `Result`; failures are values, never thrown. Convenience
// methods exist for the commands the shell used to expose as named IPC calls,
// so no legacy `invoke(...)` needs a home outside this layer.

import {
  isOutput,
  type Answer,
  type Appearance,
  type ChangeSet,
  type Command,
  type ConfigReport,
  type ConnectionReport,
  type ProbeReport,
  type SecretStatus,
  type ContextExplanation,
  type ContextItem,
  type ContextFile,
  type ContextStoreDraft,
  type GlobalContextInfo,
  type StoredContextItem,
  type DirEntry,
  type LensInfo,
  type LensView,
  type LogEntry,
  type OfficeLensPayload,
  type Output,
  type RemoteSpec,
  type SessionInfo,
  type ResolvedPage,
  type Status,
  type ViewSummary,
  type WorkspaceSummary,
} from "./protocol";
import { err, ok, type Result } from "./result";
import {
  hasFolderPicker,
  type EngineEventHandler,
  type EngineTopic,
  type Transport,
  type Unsubscribe,
} from "./transport";

/** A new page binding (`binding-add`). */
export interface PageDraft {
  readonly title: string;
  readonly dir: string;
  /** View id; `undefined` lets the core use `home`. */
  readonly view?: string;
  readonly icon?: string | null;
  readonly id?: string | null;
}

/** A partial page update (`binding-update`). */
export interface PageChanges {
  readonly title?: string | null;
  readonly icon?: string | null;
  readonly dir?: string | null;
  readonly view?: string | null;
}

/**
 * A partial `config.json` patch: objects merge recursively, arrays and scalars
 * replace, and `null` removes a key. Untyped on purpose — the core validates
 * the merged document against its own schema before writing.
 */
export type ConfigPatch = Readonly<Record<string, unknown>>;

type OutputData<K extends Output["output"]> =
  Extract<Output, { output: K }> extends { data: infer D } ? D : void;

/** Pull the `data` of a specific output variant, or a typed decode error. */
const extract = <K extends Output["output"]>(
  result: Result<Output>,
  kind: K,
): Result<OutputData<K>> => {
  if (!result.ok) return result;
  const output = result.value;
  if (!isOutput(output, kind)) {
    return err("decode", `expected output '${kind}', got '${output.output}'`);
  }
  const data = "data" in output ? (output.data as OutputData<K>) : (undefined as OutputData<K>);
  return ok(data);
};

export interface CoveClient {
  readonly transport: Transport;
  readonly officeRoot: string;

  /** Send a command against the client's default office root. */
  call(command: Command): Promise<Result<Output>>;
  /** Send a command against an explicit root (a focus that is its own root). */
  callWithRoot(root: string, command: Command): Promise<Result<Output>>;

  /** The engine event family; forwards to the transport. */
  subscribe(
    topic: EngineTopic,
    handler: EngineEventHandler,
  ): Promise<Result<Unsubscribe>>;
  /** The optional engine-session capability, when the transport has one. */
  engineSession(): Transport | null;

  /* Focus + Lens (S03). */
  lensRender(focus: string, lens?: string): Promise<Result<LensView>>;
  lensList(focus: string): Promise<Result<readonly LensInfo[]>>;

  /* Office read model. */
  status(): Promise<Result<Status>>;
  /** The resolved general + composition configuration (S08/S29). */
  config(): Promise<Result<ConfigReport>>;
  /**
   * Persist the light / dark / system choice in `config.json` and return the
   * resolved configuration. Applying the theme is the caller's job; this only
   * records the decision.
   */
  setAppearance(appearance: Appearance): Promise<Result<ConfigReport>>;
  /**
   * Persist the latest model pick in `config.json` (`providers.model`) and
   * return the resolved configuration. The next app start and every new chat
   * use it.
   */
  setModelPreference(provider: string, model: string): Promise<Result<ConfigReport>>;
  /**
   * Merge a partial configuration patch into `config.json` and return the
   * resolved configuration (S49/S50). Objects merge, arrays replace, `null`
   * deletes — so a caller sends only the block it changed.
   */
  configSet(patch: ConfigPatch): Promise<Result<ConfigReport>>;
  /**
   * Store a provider's API key in Cove's `0600` secrets file. The key never
   * enters `config.json` and is never echoed back.
   */
  secretSet(provider: string, key: string): Promise<Result<SecretStatus>>;
  /** Forget a provider's stored key. */
  secretClear(provider: string): Promise<Result<SecretStatus>>;
  /** Discover the models an endpoint advertises (`GET {baseUrl}/models`). */
  modelsProbe(provider: string): Promise<Result<ProbeReport>>;
  /** Test a provider connection — reachable, model count, key source. */
  modelsTest(provider: string): Promise<Result<ConnectionReport>>;
  /** The workspace switcher summaries, in rail order (S29). */
  workspaces(): Promise<Result<readonly WorkspaceSummary[]>>;
  /** Views a page can use, with whether each is bound. */
  views(): Promise<Result<readonly ViewSummary[]>>;
  /** Create a page binding and return the resolved configuration. */
  bindingAdd(draft: PageDraft): Promise<Result<ConfigReport>>;
  /** Rename a page, change its view, or rebind its directory. */
  bindingUpdate(id: string, changes: PageChanges): Promise<Result<ConfigReport>>;
  /** Remove a page (the core refuses `home` and the last page). */
  bindingRemove(id: string): Promise<Result<ConfigReport>>;
  /**
   * Ask the host for a directory. A transport without a native picker reports
   * `unsupported`; the dialog keeps a typed path field as the fallback.
   */
  pickFolder(start?: string): Promise<Result<string | null>>;
  /** One workspace's lens-resolved page; defaults to the active workspace (S29). */
  layout(workspace?: string): Promise<Result<ResolvedPage>>;
  /** The neutral global-chat working folder (`$DATA/cove/chat`). */
  chatDir(): Promise<Result<string>>;

  /* Global context and the durable context store (chat-first shell). */
  globalContext(): Promise<Result<GlobalContextInfo>>;
  setGlobalContext(text: string): Promise<Result<GlobalContextInfo>>;
  contextStoreList(): Promise<Result<readonly StoredContextItem[]>>;
  contextStoreAdd(item: ContextStoreDraft): Promise<Result<StoredContextItem>>;
  contextStoreRemove(id: string): Promise<Result<readonly StoredContextItem[]>>;
  office(): Promise<Result<OfficeLensPayload>>;
  readText(file: string): Promise<Result<string>>;
  listDir(path: string): Promise<Result<readonly DirEntry[]>>;
  searchFiles(query: string, limit?: number): Promise<Result<readonly string[]>>;
  dirExists(path: string): Promise<Result<boolean>>;
  todoAdd(source: string): Promise<Result<string>>;
  todoNew(name: string, content?: string): Promise<Result<string>>;

  /* Staged change sets (S05) — the review surface. */
  changesList(): Promise<Result<readonly ChangeSet[]>>;
  changesShow(id: string): Promise<Result<ChangeSet>>;
  changesApprove(id: string): Promise<Result<ChangeSet>>;
  changesApply(id: string): Promise<Result<ChangeSet>>;
  changesReject(id: string): Promise<Result<ChangeSet>>;
  changesRevert(id: string, file?: string): Promise<Result<ChangeSet>>;

  /* The durable attention log (S27) — the activity timeline's source. */
  log(): Promise<Result<readonly LogEntry[]>>;

  /* Engine session discovery. */
  /** The global chat history (`$DATA/cove/sessions`), newest first. */
  sessions(limit?: number): Promise<Result<readonly SessionInfo[]>>;
  /** The global chat session store directory. */
  sessionsDir(): Promise<Result<string>>;
  ask(prompt: string, includeGlobal?: boolean): Promise<Result<Answer>>;
  /** Send a prompt with explicit context items attached (S32). */
  askWithContext(
    prompt: string,
    context: readonly ContextItem[],
    includeGlobal?: boolean,
  ): Promise<Result<Answer>>;
  contextExplain(focus?: string): Promise<Result<ContextExplanation>>;
  engineSessions(cwd?: string, remote?: RemoteSpec | null): Promise<Result<readonly SessionInfo[]>>;
  engineContextFiles(
    cwd?: string,
    remote?: RemoteSpec | null,
  ): Promise<Result<readonly ContextFile[]>>;
  engineResolveDir(path?: string, remote?: RemoteSpec | null): Promise<Result<string>>;
}

export const createClient = (transport: Transport, officeRoot: string): CoveClient => {
  const call = (command: Command): Promise<Result<Output>> =>
    transport.call(officeRoot, command);
  const callWithRoot = (root: string, command: Command): Promise<Result<Output>> =>
    transport.call(root, command);

  const render = (focus: string, lens?: string): Promise<Result<LensView>> =>
    callWithRoot(focus, { command: "lens-render", focus, lens: lens ?? null }).then((r) =>
      extract(r, "rendered"),
    );

  return {
    transport,
    officeRoot,
    call,
    callWithRoot,

    subscribe: (topic, handler) => transport.subscribe(topic, handler),
    engineSession: () =>
      typeof (transport as { piStart?: unknown }).piStart === "function" ? transport : null,

    lensRender: render,
    lensList: (focus) =>
      callWithRoot(focus, { command: "lens-list", focus }).then((r) => extract(r, "lenses")),

    status: () => call({ command: "status" }).then((r) => extract(r, "status")),
    config: () => call({ command: "config" }).then((r) => extract(r, "config")),
    setAppearance: (appearance) =>
      call({ command: "set-appearance", appearance }).then((r) => extract(r, "config")),
    setModelPreference: (provider, model) =>
      call({ command: "set-model", provider, model }).then((r) => extract(r, "config")),
    configSet: (patch) =>
      call({ command: "config-set", patch }).then((r) => extract(r, "config")),
    secretSet: (provider, key) =>
      call({ command: "secret-set", provider, key }).then((r) => extract(r, "secret")),
    secretClear: (provider) =>
      call({ command: "secret-clear", provider }).then((r) => extract(r, "secret")),
    modelsProbe: (provider) =>
      call({ command: "models-probe", provider }).then((r) => extract(r, "models")),
    modelsTest: (provider) =>
      call({ command: "models-test", provider }).then((r) => extract(r, "connection")),
    workspaces: () => call({ command: "workspaces" }).then((r) => extract(r, "workspaces")),
    views: () => call({ command: "views" }).then((r) => extract(r, "views")),
    bindingAdd: (draft) =>
      call({
        command: "binding-add",
        id: draft.id ?? null,
        title: draft.title,
        icon: draft.icon ?? null,
        dir: draft.dir,
        view: draft.view ?? "home",
      }).then((r) => extract(r, "config")),
    bindingUpdate: (id, changes) =>
      call({
        command: "binding-update",
        id,
        title: changes.title ?? null,
        icon: changes.icon ?? null,
        dir: changes.dir ?? null,
        view: changes.view ?? null,
      }).then((r) => extract(r, "config")),
    bindingRemove: (id) =>
      call({ command: "binding-remove", id }).then((r) => extract(r, "config")),
    pickFolder: (start) => {
      if (hasFolderPicker(transport)) return transport.pickFolder(start ?? null);
      return Promise.resolve(
        err("unsupported", "this transport has no native folder picker"),
      );
    },
    layout: (workspace) =>
      call({ command: "layout", workspace: workspace ?? null }).then((r) =>
        extract(r, "layout"),
      ),
    chatDir: () => call({ command: "chat-dir" }).then((r) => extract(r, "text")),
    globalContext: () =>
      call({ command: "global-context" }).then((r) => extract(r, "global-context")),
    setGlobalContext: (text) =>
      call({ command: "global-context-set", text }).then((r) =>
        extract(r, "global-context"),
      ),
    contextStoreList: () =>
      call({ command: "context-store-list" }).then((r) => extract(r, "context-store")),
    contextStoreAdd: (item) =>
      call({ command: "context-store-add", item }).then((r) =>
        extract(r, "context-store-item"),
      ),
    contextStoreRemove: (id) =>
      call({ command: "context-store-remove", id }).then((r) =>
        extract(r, "context-store"),
      ),
    office: () => call({ command: "office" }).then((r) => extract(r, "office") as Result<OfficeLensPayload>),
    readText: (file) => call({ command: "read", file }).then((r) => extract(r, "text")),
    listDir: (path) => call({ command: "list-dir", path }).then((r) => extract(r, "entries")),
    searchFiles: (query, limit) =>
      call({ command: "search", query, limit }).then((r) => extract(r, "files")),
    dirExists: (path) =>
      call({ command: "dir-exists", path }).then((r) => extract(r, "exists")),
    todoAdd: (source) =>
      call({ command: "todo-add", source }).then((r) => extract(r, "written")),
    todoNew: (name, content) =>
      call({ command: "todo-new", name, content }).then((r) => extract(r, "written")),

    changesList: () =>
      call({ command: "changes-list" }).then((r) => extract(r, "changes")),
    changesShow: (id) =>
      callWithRoot(officeRoot, { command: "changes-show", id }).then((r) =>
        extract(r, "change"),
      ),
    changesApprove: (id) =>
      call({ command: "changes-approve", id }).then((r) => extract(r, "change")),
    changesApply: (id) =>
      call({ command: "changes-apply", id }).then((r) => extract(r, "change")),
    changesReject: (id) =>
      call({ command: "changes-reject", id }).then((r) => extract(r, "change")),
    changesRevert: (id, file) =>
      call({ command: "changes-revert", id, file: file ?? null }).then((r) =>
        extract(r, "change"),
      ),

    log: () => call({ command: "log" }).then((r) => extract(r, "log")),

    sessions: (limit) =>
      call({ command: "sessions", limit: limit ?? null }).then((r) => extract(r, "sessions")),
    sessionsDir: () => call({ command: "sessions-dir" }).then((r) => extract(r, "text")),
    ask: (prompt, includeGlobal) =>
      call({
        command: "ask",
        prompt,
        ...(includeGlobal === undefined ? {} : { include_global: includeGlobal }),
      }).then((r) => extract(r, "answer")),
    askWithContext: (prompt, context, includeGlobal) =>
      call({
        command: "ask-with-context",
        prompt,
        context,
        ...(includeGlobal === undefined ? {} : { include_global: includeGlobal }),
      }).then((r) => extract(r, "answer")),
    contextExplain: (focus) =>
      call({ command: "context-explain", focus: focus ?? null }).then((r) =>
        extract(r, "context-explanation"),
      ),
    engineSessions: (cwd, remote) =>
      call({ command: "engine-sessions", cwd, remote: remote ?? null }).then((r) =>
        extract(r, "sessions"),
      ),
    engineContextFiles: (cwd, remote) =>
      call({ command: "engine-context-files", cwd, remote: remote ?? null }).then((r) =>
        extract(r, "context-files"),
      ),
    engineResolveDir: (path, remote) =>
      call({ command: "engine-resolve-dir", path: path ?? null, remote: remote ?? null }).then((r) =>
        extract(r, "text"),
      ),
  };
};

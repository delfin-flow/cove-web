// Typed bindings to the `cove-core` client protocol.
//
// These mirror the Rust types in `crates/cove-core/src/commands/mod.rs`,
// `crates/cove-core/src/lens/mod.rs` and the Office read model exactly: the
// `command` tag is the request discriminator, the `output` tag is the response
// discriminator. Nothing here performs I/O — adapters carry these values.

/* ------------------------------------------------------------------ */
/* Domain payloads                                                     */
/* ------------------------------------------------------------------ */

export interface LensInfo {
  readonly id: string;
  readonly version: number;
  readonly title: string;
}

/** The generic lens envelope (S03) — one shape for every lens. */
export interface LensView {
  readonly schema: string;
  readonly version: number;
  /** `null` is the typed empty view: no lens applies to the focus. */
  readonly lens: string | null;
  readonly lens_version: number;
  readonly focus: string;
  readonly data: unknown;
}

export const LENS_VIEW_SCHEMA = "cove.lens.view";
export const LENS_VIEW_VERSION = 1;

/** The `office` lens payload (`cove.lens.office`). */
export interface OfficeLensPayload {
  readonly view?: string;
  readonly root?: string;
  readonly plan?: Plan;
  readonly handoffs?: readonly Handoff[];
  readonly todo?: readonly TodoItem[];
  readonly docs?: readonly unknown[];
  readonly deliverables?: readonly string[];
}

/** A handoff note as the Office read model exposes it (S04/S29 widgets). */
export type HandoffStatus = "open" | "done";

export type HandoffDisposition =
  | { readonly kind: "normal" }
  | { readonly kind: "awaiting-approval"; readonly question?: string | null }
  | { readonly kind: "blocked"; readonly reason: string };

export interface Handoff {
  readonly stem: string;
  readonly path: string;
  readonly title: string;
  readonly status: HandoffStatus;
  readonly date?: string | null;
  readonly model?: string | null;
  readonly agent_skill?: string | null;
  readonly project?: string | null;
  readonly source_session?: string | null;
  readonly priority?: string | null;
  readonly disposition?: HandoffDisposition;
  readonly question?: string | null;
  readonly result?: string | null;
  readonly content: string;
}

/** A transient todo drop-zone entry. */
export interface TodoItem {
  readonly name: string;
  readonly path: string;
  readonly title?: string | null;
  readonly is_dir: boolean;
}

export interface Plan {
  readonly path?: string;
  readonly preamble?: string;
  readonly sections: readonly PlanSection[];
}

export interface PlanSection {
  readonly title: string;
  readonly active: boolean;
  /** Inclusive 1-based `PLAN.md` line span (latest core; older payloads omit it). */
  readonly line_start?: number;
  readonly line_end?: number;
  readonly items: readonly PlanItem[];
}

export interface PlanItem {
  readonly section?: string;
  readonly what: string;
  readonly why?: string | null;
  readonly detail?: string | null;
  readonly next_action?: string | null;
  /** Inclusive 1-based `PLAN.md` line span (latest core; older payloads omit it). */
  readonly line_start?: number;
  readonly line_end?: number;
}

/** The `markdown` lens payload. */
export interface MarkdownLensPayload {
  readonly path: string;
  readonly title: string | null;
  readonly headings: readonly MarkdownHeading[];
  readonly heading_count: number;
  readonly frontmatter: Readonly<Record<string, string>>;
  readonly bytes: number;
  readonly binary: boolean;
}

export interface MarkdownHeading {
  readonly level: number;
  readonly text: string;
}

export interface Status {
  readonly office: string;
  readonly plan_sections: number;
  readonly plan_items: number;
  readonly handoffs_open: number;
  readonly handoffs_done: number;
  readonly handoffs_parked: number;
  readonly todo: number;
  readonly docs: number;
}

export interface RemoteSpec {
  readonly host: string;
  readonly user?: string | null;
  readonly port?: number | null;
}

/**
 * The deterministic tool policy a live session starts with (S33). Enforced by
 * the engine process flags, not by a prompt instruction. Wire shape:
 * `{ "mode": "default" }`, `{ "mode": "read-only" }` or
 * `{ "mode": "allowlist", "tools": ["read"] }`.
 */
export type ToolPolicy =
  | { readonly mode: "default" }
  | { readonly mode: "read-only" }
  | { readonly mode: "allowlist"; readonly tools: readonly string[] };

export interface SessionInfo {
  readonly id: string;
  readonly name?: string | null;
  readonly path: string;
  readonly timestamp?: string;
  readonly modified_ms?: number;
}

export interface ContextFile {
  readonly scope: string;
  readonly path: string;
}

/* ------------------------------------------------------------------ */
/* Engine events (S01/S31)                                             */
/* ------------------------------------------------------------------ */

/**
 * The typed engine output stream — the wire shape of
 * `crates/cove-core/src/contracts/engine.rs::EngineEvent`.
 *
 * Serde encodes the enum with an `event` tag (kebab-case variants) and keeps
 * the Rust field names, so optional values arrive as `null`, not omitted.
 * `raw` is the untouched engine record; clients render from the typed fields
 * and never parse it.
 */
export type EngineEvent =
  | { readonly event: "agent-start"; readonly raw: unknown }
  | { readonly event: "agent-settled"; readonly raw: unknown }
  | {
      readonly event: "message-update";
      readonly raw: unknown;
      readonly event_type: string;
      readonly delta: string | null;
    }
  | {
      readonly event: "message-end";
      readonly raw: unknown;
      readonly role: string | null;
    }
  | {
      readonly event: "thinking-level-changed";
      readonly raw: unknown;
      readonly level: string | null;
    }
  | {
      readonly event: "tool-start";
      readonly raw: unknown;
      readonly tool_call_id: string | null;
      readonly tool_name: string;
      readonly args: unknown;
    }
  | {
      readonly event: "tool-update";
      readonly raw: unknown;
      readonly tool_call_id: string | null;
      readonly partial: unknown;
    }
  | {
      readonly event: "tool-end";
      readonly raw: unknown;
      readonly tool_call_id: string | null;
      readonly result: unknown;
      readonly is_error: boolean;
    }
  | {
      readonly event: "bash-update";
      readonly raw: unknown;
      readonly id: string | null;
      readonly delta: string;
    }
  | {
      readonly event: "extension-ui-request";
      readonly raw: unknown;
      readonly id: string | null;
      readonly method: string;
      readonly title: string | null;
      readonly message: string | null;
    }
  | {
      readonly event: "response";
      readonly raw: unknown;
      readonly id: string | null;
      readonly command: string | null;
      readonly success: boolean;
      readonly data: unknown;
      readonly error: string | null;
    }
  | {
      readonly event: "parse-error";
      readonly raw: unknown;
      readonly error: string;
    }
  | { readonly event: "stderr"; readonly line: string }
  | { readonly event: "exit" }
  | { readonly event: "unknown"; readonly raw: unknown };

export type BlockKind =
  | "global"
  | "office"
  | "focus"
  | "plan"
  | "handoffs"
  | "todo"
  | "attachment";

export interface BlockExplanation {
  readonly id: string;
  readonly kind: BlockKind;
  readonly source: string;
  readonly focus?: string | null;
  readonly bytes: number;
  readonly tokens: number;
}

export interface ContextExplanation {
  readonly blocks: readonly BlockExplanation[];
  readonly total_tokens: number;
  readonly estimated: boolean;
}

/* ------------------------------------------------------------------ */
/* Context items — explicit references attached to a prompt (S32)      */
/* ------------------------------------------------------------------ */

/**
 * `chat` is a summary of another conversation; `research` is a research
 * thread — done (its findings come back as context) or still to do (the item
 * asks the agent to run it). Both are *sources* like a file: the panel shows
 * them the same way. The core must learn these kinds before they can be sent.
 */
export type ContextItemKind = "file" | "range" | "note" | "dir" | "chat" | "research";

/** Where an item came from — never by itself a trust decision (S33). */
export type ContextOrigin = "user-selected" | "derived";

/** How much authority an item's content may carry (S33). */
export type TrustLevel = "untrusted" | "trusted";

/**
 * One context reference the client attaches explicitly. The core reads only
 * this reference — a file, an inclusive 1-based line range, free text, or a
 * bounded single-level directory listing — and labels it as untrusted data.
 *
 * Provenance travels with the item: a stable `id`, `origin`, `trust_level`
 * (untrusted by default), the ids it was `derived_from`, and the content `hash`
 * when known. All provenance fields are optional, so a pre-S33 payload is valid.
 */
export interface ContextItem {
  readonly id?: string;
  readonly kind: ContextItemKind;
  readonly path?: string;
  readonly start?: number;
  readonly end?: number;
  readonly text?: string;
  readonly origin?: ContextOrigin;
  readonly trust_level?: TrustLevel;
  readonly derived_from?: readonly string[];
  readonly hash?: string;
}

/** The owner-authored global context (empty by default). */
export interface GlobalContextInfo {
  readonly path: string;
  readonly text: string;
  readonly bytes: number;
  readonly enabled: boolean;
}

/** One durable context-store item. */
export interface StoredContextItem {
  readonly id: string;
  readonly title: string;
  readonly kind: ContextItemKind;
  readonly path?: string | null;
  readonly start?: number | null;
  readonly end?: number | null;
  readonly text?: string | null;
  readonly created: number;
}

/** A draft sent to `context-store-add`; the core assigns id and timestamp. */
export interface ContextStoreDraft {
  readonly title?: string;
  readonly kind: ContextItemKind;
  readonly path?: string | null;
  readonly start?: number | null;
  readonly end?: number | null;
  readonly text?: string | null;
}

/** Provider-reported usage — present only when the engine reported it. */
export interface TokenUsage {
  readonly input: number;
  readonly output: number;
  readonly cache_read: number;
  readonly cache_write: number;
  readonly reasoning?: number | null;
  readonly total_tokens: number;
  readonly cost_total: number;
}

export interface SessionAccounting {
  readonly estimated_context_tokens: number;
  readonly estimated: boolean;
  readonly context: ContextExplanation;
  readonly provider_reported?: TokenUsage;
}

export interface DirEntry {
  readonly name: string;
  readonly path: string;
  readonly is_dir: boolean;
}

export interface StorageFileSpec {
  readonly path: string;
  readonly content?: string | null;
  readonly delete?: boolean;
  readonly expect_before?: string | null;
}

export interface CommitReport {
  readonly id: string;
  readonly actions: number;
  readonly bytes: number;
}

export interface Answer {
  readonly prompt: string;
  readonly response: string;
  readonly accounting: SessionAccounting;
}

/* ------------------------------------------------------------------ */
/* Configuration (S08)                                                  */
/* ------------------------------------------------------------------ */

/**
 * The composition model (S29) — the wire shape the shell walks.
 *
 * A workspace is a focus plus a page tree; the tree is `rail` / `bar` / `split`
 * / `stack`, and a `stack`/`bar` carries lens-widgets. The shell renders the
 * resolved tree generically, never hard-coded regions. Mirrors
 * `crates/cove-core/src/config/mod.rs` + `composition.rs`.
 */
export type SplitDirection = "row" | "column";

/** A resolved widget — a lens instance bound to a focus. */
export interface ResolvedWidget {
  readonly id: string;
  readonly lens?: string | null;
  readonly focus?: string | null;
  readonly config?: unknown;
  /**
   * Filled by the core's lens resolution. Undefined means the composition is
   * structural (not yet resolved); `null` is the **typed empty view** for a
   * widget that declared a lens which does not apply.
   */
  readonly resolved_lens?: string | null;
}

/** A split child with its flex weight (`0` = intrinsic size). */
export interface ResolvedSized {
  readonly weight: number;
  readonly node: ResolvedNode;
}

/** A node of the composition tree. */
export type ResolvedNode =
  | { readonly kind: "rail"; readonly size: number }
  | {
      readonly kind: "bar";
      readonly id: string;
      readonly size: number;
      readonly widgets: readonly ResolvedWidget[];
    }
  | {
      readonly kind: "split";
      readonly direction: SplitDirection;
      readonly children: readonly ResolvedSized[];
    }
  | { readonly kind: "stack"; readonly widgets: readonly ResolvedWidget[] };

/** A resolved workspace page (the tree the shell renders). */
export interface ResolvedWorkspace {
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  /** `null` means the Office root. */
  readonly focus: string | null;
  /** The view this page references, when it names one. */
  readonly view?: string | null;
  readonly layout: ResolvedNode;
}

/** Every workspace and the active one — the shape `config` returns. */
export interface ResolvedComposition {
  readonly active: string;
  readonly workspaces: readonly ResolvedWorkspace[];
}

/** A workspace as the rail switcher needs it. */
export interface WorkspaceSummary {
  readonly id: string;
  readonly title: string;
  readonly icon: string;
  readonly focus: string;
  /** The view this page references, when it names one. */
  readonly view?: string | null;
  readonly active: boolean;
}

/** A view a page can use, and whether any page binds it. */
export interface ViewSummary {
  readonly id: string;
  readonly title: string;
  readonly bound: boolean;
}

/** One workspace's lens-resolved page (`layout` command). */
export interface ResolvedPage {
  readonly workspace: WorkspaceSummary;
  readonly layout: ResolvedNode;
  readonly warnings: readonly string[];
}

export type Appearance = "light" | "dark" | "system";

/** What kind of endpoint a provider entry points at. */
export type ProviderKind = "local" | "anthropic" | "openai" | "open-router" | "compatible";

/** A model the owner added by hand (an endpoint with no usable `/models`). */
export interface ModelEntry {
  readonly id: string;
  readonly label?: string | null;
  /** The provider the model belongs to; absent means "the engine's own". */
  readonly provider?: string | null;
}

/**
 * One configured provider connection. `api_key_ref` is a **reference**
 * (`env:VAR`, `file:<id>`, `keyring:<service>`), never the key itself.
 */
export interface ProviderEntry {
  readonly id: string;
  readonly kind: ProviderKind;
  readonly label?: string | null;
  /** The OpenAI-compatible base URL, ending in `/v1` where applicable. */
  readonly base_url?: string | null;
  readonly api_key_ref?: string | null;
  readonly api_key_env?: string | null;
  /** Models added by hand for this endpoint. */
  readonly models: readonly ModelEntry[];
}

/** One role → model → effort binding (the `purposes` table). */
export interface PurposeBinding {
  readonly model?: string | null;
  readonly effort?: string | null;
}

/** The role → model → effort table. */
export interface Purposes {
  readonly chat: PurposeBinding;
  readonly experts: PurposeBinding;
  readonly office: PurposeBinding;
  readonly research: PurposeBinding;
  readonly summary: PurposeBinding;
}

/** The chat shortlist (S49): small, ordered, one default, plus the effort. */
export interface ChatModels {
  readonly shortlist: readonly ModelEntry[];
  readonly default?: string | null;
  readonly effort?: string | null;
  readonly purposes: Purposes;
}

/** Advanced, platform-neutral paths and switches. */
export interface AdvancedConfig {
  readonly scratch_dir?: string | null;
  readonly log_dir?: string | null;
  readonly session_dir?: string | null;
  readonly engine_trace: boolean;
}

export interface GeneralConfig {
  readonly schema: number;
  readonly providers: {
    readonly engine?: string | null;
    readonly model?: string | null;
    /** Configured connections; omitted by an older core. */
    readonly entries?: readonly ProviderEntry[];
  };
  readonly paths: { readonly office?: string | null; readonly assets?: string | null };
  readonly defaults: {
    readonly appearance: Appearance;
    readonly confirm_destructive: boolean;
  };
  /** The chat shortlist, effort and purposes; omitted by an older core. */
  readonly models?: ChatModels;
  readonly advanced?: AdvancedConfig;
}

/** The shortlist block with every field defaulted — one place to read it. */
export const chatModels = (config: GeneralConfig | undefined): ChatModels =>
  config?.models ?? {
    shortlist: [],
    default: null,
    effort: null,
    purposes: {
      chat: {},
      experts: {},
      office: {},
      research: {},
      summary: {},
    },
  };

/** The configured provider connections, or an empty list. */
export const providerEntries = (config: GeneralConfig | undefined): readonly ProviderEntry[] =>
  config?.providers.entries ?? [];

/** One model an endpoint advertised (`models-probe`). */
export interface DiscoveredModel {
  readonly id: string;
  readonly label?: string | null;
}

/** The probe's answer — a failure is data, not a thrown error. */
export interface ProbeReport {
  readonly provider: string;
  readonly base_url?: string | null;
  readonly ok: boolean;
  readonly models: readonly DiscoveredModel[];
  readonly http_status?: number | null;
  /** `environment` · `file` · `keyring`; `null` when the endpoint needed none. */
  readonly key_source?: string | null;
  /** `curl`, or `unavailable` when no HTTP transport exists on the host. */
  readonly transport: string;
  readonly error?: string | null;
}

/** The test-connection answer (`models-test`). */
export interface ConnectionReport {
  readonly provider: string;
  readonly ok: boolean;
  readonly message: string;
  readonly key_source?: string | null;
  readonly model_count: number;
  readonly http_status?: number | null;
}

/** A provider's credential status — never the key itself. */
export interface SecretStatus {
  readonly provider: string;
  readonly configured: boolean;
  readonly source?: string | null;
  readonly reference?: string | null;
}

/** The resolved configuration returned by the `config` command. */
export interface ConfigReport {
  readonly config_dir: string;
  readonly general_path: string;
  readonly layout_path: string;
  readonly general: GeneralConfig;
  readonly layout: ResolvedComposition;
  readonly warnings: readonly string[];
}

/* ------------------------------------------------------------------ */
/* Change sets (S05) — the review surface                               */
/* ------------------------------------------------------------------ */

export type ChangeKind = "created" | "modified" | "deleted";
export type ChangeState =
  | "proposed"
  | "approved"
  | "rejected"
  | "applied"
  | "reverted";

/** One rendered diff line, shipped by the core (`changes::DiffLine`). */
export type DiffLine =
  | { readonly kind: "context"; readonly text: string }
  | { readonly kind: "removed"; readonly text: string }
  | { readonly kind: "added"; readonly text: string };

export interface FileChange {
  readonly path: string;
  readonly kind: ChangeKind;
  readonly before_hash?: string | null;
  readonly after_hash?: string | null;
  readonly before?: string | null;
  readonly after?: string | null;
  readonly binary: boolean;
  readonly summary?: string | null;
  /** The core-rendered diff lines; `null` for binary files / pre-diff records. */
  readonly diff?: readonly DiffLine[] | null;
}

export interface ChangeSetProvenance {
  readonly task?: string | null;
  readonly agent?: string | null;
  readonly context?: string | null;
}

export interface ChangeSet {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly provenance?: ChangeSetProvenance;
  readonly state: ChangeState;
  readonly created_at: number;
  readonly files: readonly FileChange[];
}

/** One line in the activity timeline / durable log (S27). */
export interface LogEntry {
  readonly id: string;
  readonly at: number;
  readonly level: string;
  readonly title: string;
  readonly body?: string;
  readonly hidden?: boolean;
}

/** Plain-language review vocabulary — never Git words (design §2.2). */
export const changeStateLabel = (state: ChangeState): string => {
  switch (state) {
    case "proposed":
      return "Proposed";
    case "approved":
      return "Approved";
    case "rejected":
      return "Rejected";
    case "applied":
      return "Applied";
    case "reverted":
      return "Reverted";
  }
};

/* ------------------------------------------------------------------ */
/* Command — the request surface                                       */
/* ------------------------------------------------------------------ */

export type HandoffFilter = "all" | "open" | "done";

export interface LensMutation {
  readonly op: string;
  readonly args: unknown;
}

export type Command =
  | { readonly command: "status" }
  | { readonly command: "config" }
  | { readonly command: "set-appearance"; readonly appearance: Appearance }
  | {
      readonly command: "set-model";
      readonly model: string;
      readonly provider?: string | null;
    }
  | { readonly command: "config-set"; readonly patch: unknown }
  | { readonly command: "secret-set"; readonly provider: string; readonly key: string }
  | { readonly command: "secret-clear"; readonly provider: string }
  | { readonly command: "models-probe"; readonly provider: string }
  | { readonly command: "models-test"; readonly provider: string }
  | { readonly command: "workspaces" }
  | { readonly command: "views" }
  | {
      readonly command: "binding-add";
      readonly id?: string | null;
      readonly title: string;
      readonly icon?: string | null;
      readonly dir: string;
      readonly view: string;
    }
  | {
      readonly command: "binding-update";
      readonly id: string;
      readonly title?: string | null;
      readonly icon?: string | null;
      readonly dir?: string | null;
      readonly view?: string | null;
    }
  | { readonly command: "binding-remove"; readonly id: string }
  | { readonly command: "layout"; readonly workspace?: string | null }
  | { readonly command: "chat-dir" }
  | { readonly command: "global-context" }
  | { readonly command: "global-context-set"; readonly text: string }
  | { readonly command: "context-store-list" }
  | { readonly command: "context-store-add"; readonly item: ContextStoreDraft }
  | { readonly command: "context-store-remove"; readonly id: string }
  | { readonly command: "office" }
  | { readonly command: "dir-exists"; readonly path: string }
  | { readonly command: "plan" }
  | { readonly command: "todo" }
  | { readonly command: "handoffs"; readonly which?: HandoffFilter }
  | { readonly command: "docs" }
  | { readonly command: "review"; readonly file: string }
  | { readonly command: "context" }
  | { readonly command: "context-explain"; readonly focus?: string | null }
  | {
      readonly command: "ask";
      readonly prompt: string;
      readonly include_global?: boolean;
    }
  | {
      readonly command: "ask-with-context";
      readonly prompt: string;
      readonly context: readonly ContextItem[];
      readonly include_global?: boolean;
    }
  | { readonly command: "sessions"; readonly limit?: number | null }
  | { readonly command: "sessions-dir" }
  | {
      readonly command: "engine-sessions";
      readonly cwd?: string;
      readonly remote?: RemoteSpec | null;
    }
  | {
      readonly command: "engine-context-files";
      readonly cwd?: string;
      readonly remote?: RemoteSpec | null;
    }
  | { readonly command: "engine-agent-dir"; readonly remote?: RemoteSpec | null }
  | {
      readonly command: "engine-resolve-dir";
      readonly path?: string | null;
      readonly remote?: RemoteSpec | null;
    }
  | { readonly command: "todo-add"; readonly source: string }
  | { readonly command: "todo-new"; readonly name: string; readonly content?: string }
  | { readonly command: "list-dir"; readonly path: string }
  | { readonly command: "search"; readonly query: string; readonly limit?: number }
  | { readonly command: "read"; readonly file: string }
  | { readonly command: "changes-list" }
  | { readonly command: "changes-show"; readonly id: string }
  | { readonly command: "changes-approve"; readonly id: string }
  | { readonly command: "changes-reject"; readonly id: string }
  | { readonly command: "changes-apply"; readonly id: string }
  | {
      readonly command: "changes-revert";
      readonly id: string;
      readonly file?: string | null;
    }
  | { readonly command: "log" }
  | { readonly command: "storage-apply"; readonly files: readonly StorageFileSpec[] }
  | { readonly command: "storage-pending" }
  | { readonly command: "storage-recover" }
  | { readonly command: "storage-verify"; readonly id: string }
  | { readonly command: "storage-repair"; readonly id: string }
  | { readonly command: "changes-list" }
  | { readonly command: "changes-show"; readonly id: string }
  | { readonly command: "changes-propose"; readonly draft: unknown }
  | { readonly command: "changes-approve"; readonly id: string }
  | { readonly command: "changes-reject"; readonly id: string }
  | { readonly command: "changes-apply"; readonly id: string }
  | { readonly command: "changes-revert"; readonly id: string; readonly file?: string | null }
  | { readonly command: "lens-list"; readonly focus: string }
  | { readonly command: "lens-render"; readonly focus: string; readonly lens?: string | null }
  | {
      readonly command: "lens-apply";
      readonly focus: string;
      readonly lens: string;
      readonly mutation: LensMutation;
    };

/* ------------------------------------------------------------------ */
/* Output — the typed response                                         */
/* ------------------------------------------------------------------ */

// `Output` is adjacently tagged: `{ output: "<kind>", data?: <payload> }`.
// Unit variants carry no `data`.
export type Output =
  | { readonly output: "status"; readonly data: Status }
  | { readonly output: "config"; readonly data: ConfigReport }
  | { readonly output: "workspaces"; readonly data: readonly WorkspaceSummary[] }
  | { readonly output: "views"; readonly data: readonly ViewSummary[] }
  | { readonly output: "layout"; readonly data: ResolvedPage }
  | { readonly output: "office"; readonly data: unknown }
  | { readonly output: "plan"; readonly data: Plan }
  | { readonly output: "todo"; readonly data: readonly unknown[] }
  | { readonly output: "handoffs"; readonly data: readonly unknown[] }
  | { readonly output: "docs"; readonly data: readonly unknown[] }
  | { readonly output: "review"; readonly data: unknown }
  | { readonly output: "context"; readonly data: unknown }
  | { readonly output: "context-explanation"; readonly data: ContextExplanation }
  | { readonly output: "answer"; readonly data: Answer }
  | { readonly output: "sessions"; readonly data: readonly SessionInfo[] }
  | { readonly output: "context-files"; readonly data: readonly ContextFile[] }
  | { readonly output: "written"; readonly data: string }
  | { readonly output: "global-context"; readonly data: GlobalContextInfo }
  | { readonly output: "context-store"; readonly data: readonly StoredContextItem[] }
  | { readonly output: "context-store-item"; readonly data: StoredContextItem }
  | { readonly output: "entries"; readonly data: readonly DirEntry[] }
  | { readonly output: "files"; readonly data: readonly string[] }
  | { readonly output: "text"; readonly data: string }
  | { readonly output: "exists"; readonly data: boolean }
  | { readonly output: "committed"; readonly data: CommitReport }
  | { readonly output: "journal"; readonly data: readonly unknown[] }
  | { readonly output: "recovered"; readonly data: readonly unknown[] }
  | { readonly output: "checks"; readonly data: readonly unknown[] }
  | { readonly output: "repaired"; readonly data: unknown }
  | { readonly output: "changes"; readonly data: readonly ChangeSet[] }
  | { readonly output: "change"; readonly data: ChangeSet }
  | { readonly output: "lenses"; readonly data: readonly LensInfo[] }
  | { readonly output: "rendered"; readonly data: LensView }
  | { readonly output: "log"; readonly data: readonly LogEntry[] }
  | { readonly output: "models"; readonly data: ProbeReport }
  | { readonly output: "connection"; readonly data: ConnectionReport }
  | { readonly output: "secret"; readonly data: SecretStatus };

/** Narrow an `Output` to a specific tag. */
export const isOutput = <K extends Output["output"]>(
  output: Output,
  kind: K,
): output is Extract<Output, { output: K }> => output.output === kind;

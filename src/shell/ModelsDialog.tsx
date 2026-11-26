// Models & providers — the shell's configuration surface (S49/S50).
//
// Five sections, in the owner's terms:
//   Providers    connections (local/LAN, Anthropic, OpenAI, OpenRouter), their
//                base URL, a key **by reference**, a test, and hand-added models;
//   Chat models  the shortlist the chat offers: ordered, one default;
//   Effort       the global default thinking level for chat;
//   Purposes     role → model → effort (chat · experts · office · research ·
//                summary) — where an expert or an office task takes its model;
//   Advanced     scratch/log/session directories and the engine trace, all
//                platform-neutral.
//
// Presentational by rule: this file reads and edits the configuration the host
// passes in and reports intent through callbacks. It never touches the network,
// the filesystem or a credential: `onProbe`/`onTest`/`onSecretSet` are the
// host's calls, and a key is write-only here — it is never rendered back.

import { useEffect, useState } from "react";

import {
  chatModels,
  providerEntries,
  type AdvancedConfig,
  type ChatModels,
  type ConfigPatch,
  type ConnectionReport,
  type GeneralConfig,
  type ModelEntry,
  type ProbeReport,
  type ProviderEntry,
  type ProviderKind,
  type PurposeBinding,
} from "../client";
import type { PageActionResult } from "./PageDialog";
import { Icon } from "./icons";
import { Select } from "./Select";

export type ModelsTab = "providers" | "chat" | "effort" | "purposes" | "advanced";

/** A model the host can offer: the engine's discovered pool. */
export interface CatalogueModel {
  readonly id: string;
  readonly label: string;
}

export type ProbeOutcome =
  | { readonly ok: true; readonly report: ProbeReport }
  | { readonly ok: false; readonly message: string };

export type TestOutcome =
  | { readonly ok: true; readonly report: ConnectionReport }
  | { readonly ok: false; readonly message: string };

export interface ModelsDialogProps {
  readonly general: GeneralConfig;
  readonly catalogue: readonly CatalogueModel[];
  readonly thinkingLevels: readonly string[];
  readonly initialTab?: ModelsTab;
  /** Merge a partial config patch; a typed failure keeps the dialog open. */
  readonly onPatch: (patch: ConfigPatch) => Promise<PageActionResult>;
  readonly onSecretSet: (provider: string, key: string) => Promise<PageActionResult>;
  readonly onSecretClear: (provider: string) => Promise<PageActionResult>;
  readonly onProbe: (provider: string) => Promise<ProbeOutcome>;
  readonly onTest: (provider: string) => Promise<TestOutcome>;
  readonly onClose: () => void;
}

const TAB_LABELS: Readonly<Record<ModelsTab, string>> = {
  providers: "Providers",
  chat: "Chat models",
  effort: "Effort",
  purposes: "Purposes",
  advanced: "Advanced",
};

const TABS: readonly ModelsTab[] = ["providers", "chat", "effort", "purposes", "advanced"];

const KIND_LABELS: Readonly<Record<ProviderKind, string>> = {
  local: "Local / LAN",
  anthropic: "Anthropic",
  openai: "OpenAI",
  "open-router": "OpenRouter",
  compatible: "Other compatible",
};

const KIND_HINTS: Readonly<Record<ProviderKind, string>> = {
  local: "An OpenAI-compatible server on this machine or the local network.",
  anthropic: "Anthropic's API (x-api-key).",
  openai: "OpenAI's API.",
  "open-router": "OpenRouter's gateway — one key, many models.",
  compatible: "Any other OpenAI-compatible endpoint.",
};

const DEFAULT_BASE_URLS: Readonly<Record<ProviderKind, string>> = {
  local: "",
  anthropic: "https://api.anthropic.com/v1",
  openai: "https://api.openai.com/v1",
  "open-router": "https://openrouter.ai/api/v1",
  compatible: "",
};

const slug = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);

const emptyProvider = (kind: ProviderKind): ProviderEntry => ({
  id: "",
  kind,
  label: "",
  base_url: DEFAULT_BASE_URLS[kind],
  api_key_ref: null,
  api_key_env: null,
  models: [],
});

const bindingOf = (purposes: ChatModels["purposes"], role: keyof ChatModels["purposes"]) =>
  purposes[role];

const PURPOSE_ROLES: readonly { readonly id: keyof ChatModels["purposes"]; readonly label: string }[] = [
  { id: "chat", label: "Chat" },
  { id: "experts", label: "Experts" },
  { id: "office", label: "Office" },
  { id: "research", label: "Research analysis" },
  { id: "summary", label: "Summary" },
];

/* ---------------------------------------------------------------- */
/* Providers                                                         */
/* ---------------------------------------------------------------- */

const ProvidersSection = ({
  entries,
  onChange,
  onSecretSet,
  onSecretClear,
  onProbe,
  onTest,
}: {
  readonly entries: readonly ProviderEntry[];
  readonly onChange: (entries: readonly ProviderEntry[]) => Promise<PageActionResult>;
  readonly onSecretSet: (provider: string, key: string) => Promise<PageActionResult>;
  readonly onSecretClear: (provider: string) => Promise<PageActionResult>;
  readonly onProbe: (provider: string) => Promise<ProbeOutcome>;
  readonly onTest: (provider: string) => Promise<TestOutcome>;
}) => {
  const [editing, setEditing] = useState<ProviderEntry | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [modelId, setModelId] = useState("");
  const [modelLabel, setModelLabel] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [discovered, setDiscovered] = useState<readonly ProbeReport["models"][number][]>([]);

  const startNew = (): void => {
    setEditing(emptyProvider("local"));
    setIsNew(true);
    setKeyDraft("");
    setStatus(null);
    setError(null);
    setDiscovered([]);
  };

  const select = (entry: ProviderEntry): void => {
    setEditing(entry);
    setIsNew(false);
    setKeyDraft("");
    setStatus(null);
    setError(null);
    setDiscovered([]);
  };

  const save = async (entry: ProviderEntry): Promise<void> => {
    const id = entry.id.trim().length > 0 ? slug(entry.id) : slug(entry.label ?? "") || "provider";
    const clean: ProviderEntry = { ...entry, id };
    const without = entries.filter((candidate) => candidate.id !== id);
    const next = isNew ? [...without, clean] : without.concat(clean);
    setBusy(true);
    const result = await onChange(next);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setEditing(clean);
    setIsNew(false);
    setStatus(null);
    setError(null);
  };

  const remove = async (entry: ProviderEntry): Promise<void> => {
    setBusy(true);
    const result = await onChange(entries.filter((candidate) => candidate.id !== entry.id));
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    await onSecretClear(entry.id);
    setEditing(null);
    setIsNew(false);
  };

  const storeKey = async (entry: ProviderEntry): Promise<void> => {
    setBusy(true);
    const result = await onSecretSet(entry.id, keyDraft);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setKeyDraft("");
    setError(null);
    setStatus("Key stored in Cove's secrets file (0600).");
  };

  const test = async (entry: ProviderEntry): Promise<void> => {
    setBusy(true);
    const outcome = await onTest(entry.id);
    setBusy(false);
    if (!outcome.ok) {
      setError(outcome.message);
      return;
    }
    const report = outcome.report;
    const key =
      report.key_source === null || report.key_source === undefined
        ? "no key"
        : `key from ${report.key_source}`;
    setError(null);
    setStatus(`${report.message} · ${key}`);
  };

  const probe = async (entry: ProviderEntry): Promise<void> => {
    setBusy(true);
    const outcome = await onProbe(entry.id);
    setBusy(false);
    if (!outcome.ok) {
      setError(outcome.message);
      return;
    }
    setDiscovered(outcome.report.models);
    setError(outcome.report.ok ? null : (outcome.report.error ?? null));
    setStatus(
      outcome.report.ok
        ? `${outcome.report.models.length} model(s) discovered${outcome.report.transport === "unavailable" ? "" : ""}.`
        : null,
    );
  };

  const addModel = async (entry: ProviderEntry, id: string, label?: string): Promise<void> => {
    const trimmed = id.trim();
    if (trimmed.length === 0) return;
    if (entry.models.some((model) => model.id === trimmed)) {
      setError(`'${trimmed}' is already added to this provider.`);
      return;
    }
    const model: ModelEntry = {
      id: trimmed,
      label: label !== undefined && label.trim().length > 0 ? label.trim() : null,
      provider: entry.id,
    };
    await save({ ...entry, models: [...entry.models, model] });
    setModelId("");
    setModelLabel("");
  };

  return (
    <div className="models-providers">
      <div className="models-provider-list">
        {entries.length === 0 ? (
          <p className="state empty">
            No provider configured yet. Add the local server, Anthropic, OpenAI or OpenRouter —
            or use the engine's own connection without adding one.
          </p>
        ) : (
          <ul>
            {entries.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className={`models-provider-row${editing?.id === entry.id ? " is-active" : ""}`}
                  onClick={() => select(entry)}
                >
                  <span className="models-provider-name">{entry.label ?? entry.id}</span>
                  <span className="models-provider-meta">
                    {KIND_LABELS[entry.kind]} · {entry.base_url ?? "no base URL"}
                  </span>
                  <span className="models-provider-meta">
                    {entry.api_key_ref ?? entry.api_key_env ?? "no key reference"} ·{" "}
                    {entry.models.length} added model(s)
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className="btn secondary" onClick={startNew}>
          <Icon name="plus" size={12} /> <span>Add provider</span>
        </button>
      </div>

      {editing === null ? (
        <p className="state empty models-hint">
          Select a provider to edit it, test the connection, store its key, or add model ids by
          hand.
        </p>
      ) : (
        <div className="models-provider-editor">
          <label className="page-field">
            <span>Label</span>
            <input
              value={editing.label ?? ""}
              placeholder="LAN server, OpenRouter…"
              onChange={(event) => setEditing({ ...editing, label: event.target.value })}
            />
          </label>
          <label className="page-field">
            <span>Id</span>
            <input
              value={editing.id}
              disabled={!isNew}
              placeholder="lan"
              onChange={(event) => setEditing({ ...editing, id: event.target.value })}
            />
          </label>
          <label className="page-field">
            <span>Kind</span>
            <Select
              label="Provider kind"
              value={editing.kind}
              options={(Object.keys(KIND_LABELS) as ProviderKind[]).map((kind) => ({
                value: kind,
                label: KIND_LABELS[kind],
              }))}
              onChange={(kind) => {
                const next = kind as ProviderKind;
                setEditing({
                  ...editing,
                  kind: next,
                  base_url:
                    (editing.base_url ?? "").length === 0
                      ? DEFAULT_BASE_URLS[next]
                      : editing.base_url,
                });
              }}
            />
          </label>
          <p className="models-hint">{KIND_HINTS[editing.kind]}</p>
          <label className="page-field">
            <span>Base URL</span>
            <input
              value={editing.base_url ?? ""}
              placeholder="http://192.168.0.83:8080/v1"
              onChange={(event) => setEditing({ ...editing, base_url: event.target.value })}
            />
          </label>
          <label className="page-field">
            <span>Key environment variable (optional)</span>
            <input
              value={editing.api_key_env ?? ""}
              placeholder="OPENROUTER_API_KEY"
              onChange={(event) =>
                setEditing({
                  ...editing,
                  api_key_env:
                    event.target.value.trim().length === 0 ? null : event.target.value.trim(),
                })
              }
            />
          </label>
          <label className="page-field">
            <span>Key</span>
            <div className="page-field-row">
              <input
                type="password"
                value={keyDraft}
                autoComplete="off"
                placeholder={
                  isNew ? "Save the provider first" : "Paste a key to store it for this provider"
                }
                disabled={isNew}
                onChange={(event) => setKeyDraft(event.target.value)}
              />
              <button
                type="button"
                className="btn secondary"
                disabled={isNew || busy || keyDraft.trim().length === 0}
                onClick={() => void storeKey(editing)}
              >
                Store
              </button>
              <button
                type="button"
                className="btn secondary"
                disabled={isNew || busy}
                onClick={() => {
                  void (async () => {
                    const result = await onSecretClear(editing.id);
                    setStatus(
                      result.ok
                        ? "Stored key removed."
                        : `The stored key could not be removed: ${result.message}`,
                    );
                  })();
                }}
              >
                Clear
              </button>
            </div>
          </label>
          <p className="models-hint">
            Keys never enter <code>config.json</code>: they are stored in Cove's{" "}
            <code>secrets.json</code> (mode 0600, the last-resort source) or read from the
            environment variable above. The OS keyring is not wired in this build — a{" "}
            <code>keyring:</code> reference reports "unavailable" rather than falling back
            silently.
          </p>

          <div className="models-actions">
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void save(editing)}
            >
              Save provider
            </button>
            <button
              type="button"
              className="btn secondary"
              disabled={busy || isNew}
              onClick={() => void test(editing)}
            >
              Test connection
            </button>
            <button
              type="button"
              className="btn secondary"
              disabled={busy || isNew}
              onClick={() => void probe(editing)}
            >
              Discover models
            </button>
            {isNew ? null : (
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => void remove(editing)}
              >
                Remove
              </button>
            )}
          </div>
          {status === null ? null : (
            <p className="state" role="status">
              {status}
            </p>
          )}
          {error === null ? null : (
            <p className="state degraded" role="alert">
              {error}
            </p>
          )}

          <div className="models-added">
            <h4>Models added by hand</h4>
            <p className="models-hint">
              For endpoints whose <code>/models</code> listing is incomplete or absent.
            </p>
            {editing.models.length === 0 ? (
              <p className="state empty">None yet.</p>
            ) : (
              <ul>
                {editing.models.map((model) => (
                  <li key={model.id}>
                    <code>{model.id}</code>
                    {model.label === null || model.label === undefined ? null : (
                      <span className="models-provider-meta"> — {model.label}</span>
                    )}
                    <button
                      type="button"
                      className="btn icon"
                      aria-label={`Remove ${model.id}`}
                      onClick={() =>
                        void save({
                          ...editing,
                          models: editing.models.filter((entry) => entry.id !== model.id),
                        })
                      }
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="page-field-row">
              <input
                aria-label="Model id"
                value={modelId}
                placeholder="qwen3-8b"
                onChange={(event) => setModelId(event.target.value)}
              />
              <input
                aria-label="Model label"
                value={modelLabel}
                placeholder="Label (optional)"
                onChange={(event) => setModelLabel(event.target.value)}
              />
              <button
                type="button"
                className="btn secondary"
                disabled={busy || isNew || modelId.trim().length === 0}
                onClick={() => void addModel(editing, modelId, modelLabel)}
              >
                Add model
              </button>
            </div>
            {discovered.length === 0 ? null : (
              <div className="models-discovered">
                <h4>Discovered</h4>
                <ul>
                  {discovered.map((model) => (
                    <li key={model.id}>
                      <code>{model.id}</code>
                      {model.label === null || model.label === undefined ? null : (
                        <span className="models-provider-meta"> — {model.label}</span>
                      )}
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => void addModel(editing, model.id, model.label ?? undefined)}
                      >
                        Add
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

/* ---------------------------------------------------------------- */
/* Chat models                                                       */
/* ---------------------------------------------------------------- */

const ChatModelsSection = ({
  models,
  catalogue,
  onChange,
}: {
  readonly models: ChatModels;
  readonly catalogue: readonly CatalogueModel[];
  readonly onChange: (models: ChatModels) => Promise<PageActionResult>;
}) => {
  const [manual, setManual] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (next: ChatModels): Promise<void> => {
    setBusy(true);
    const result = await onChange(next);
    setBusy(false);
    setError(result.ok ? null : result.message);
  };

  const move = (index: number, delta: number): void => {
    const target = index + delta;
    if (target < 0 || target >= models.shortlist.length) return;
    const next = [...models.shortlist];
    const [moved] = next.splice(index, 1);
    if (moved === undefined) return;
    next.splice(target, 0, moved);
    void save({ ...models, shortlist: next });
  };

  const add = (id: string, label?: string): void => {
    const trimmed = id.trim();
    if (trimmed.length === 0) return;
    if (models.shortlist.some((entry) => entry.id === trimmed)) {
      setError(`'${trimmed}' is already on the shortlist.`);
      return;
    }
    const entry: ModelEntry = {
      id: trimmed,
      label: label !== undefined && label.trim().length > 0 ? label.trim() : null,
    };
    void save({
      ...models,
      shortlist: [...models.shortlist, entry],
      default: models.default ?? trimmed,
    });
    setManual("");
  };

  const isCatalogue = (id: string): boolean => catalogue.some((model) => model.id === id);

  return (
    <div className="models-chat">
      <p className="models-hint">
        The chat offers this list — about six, in your order, with one default. The rest of the
        engine's pool stays behind <strong>All models</strong> in the picker.
      </p>
      {models.shortlist.length === 0 ? (
        <p className="state empty">
          Empty shortlist: the picker shows everything the engine advertises.
        </p>
      ) : (
        <ol className="models-shortlist">
          {models.shortlist.map((entry, index) => (
            <li key={entry.id} className="models-shortlist-row">
              <button
                type="button"
                className={`models-default${models.default === entry.id ? " is-default" : ""}`}
                aria-label={
                  models.default === entry.id
                    ? `${entry.id} is the default`
                    : `Make ${entry.id} the default`
                }
                title="The model a new chat opens on"
                onClick={() => void save({ ...models, default: entry.id })}
              >
                {models.default === entry.id ? "default" : "set default"}
              </button>
              <span className="models-shortlist-name">
                {entry.label ?? entry.id}
                <span className="models-provider-meta"> {entry.id}</span>
                {isCatalogue(entry.id) ? null : (
                  <span className="models-provider-meta"> · not in the pool</span>
                )}
              </span>
              <button
                type="button"
                className="btn icon"
                aria-label={`Move ${entry.id} up`}
                disabled={index === 0 || busy}
                onClick={() => move(index, -1)}
              >
                <Icon name="chevron-up" size={12} />
              </button>
              <button
                type="button"
                className="btn icon"
                aria-label={`Move ${entry.id} down`}
                disabled={index === models.shortlist.length - 1 || busy}
                onClick={() => move(index, 1)}
              >
                <Icon name="chevron-down" size={12} />
              </button>
              <button
                type="button"
                className="btn icon"
                aria-label={`Remove ${entry.id} from the shortlist`}
                disabled={busy}
                onClick={() =>
                  void save({
                    ...models,
                    shortlist: models.shortlist.filter((candidate) => candidate.id !== entry.id),
                    default: models.default === entry.id ? null : models.default,
                  })
                }
              >
                <Icon name="close" size={12} />
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="models-actions">
        <Select
          label="Add from the pool"
          value=""
          placeholder="Add from the pool…"
          disabled={busy}
          options={catalogue
            .filter((model) => !models.shortlist.some((entry) => entry.id === model.id))
            .map((model) => ({ value: model.id, label: model.label }))}
          onChange={(id) => add(id, catalogue.find((model) => model.id === id)?.label)}
        />
        <input
          aria-label="Model id"
          value={manual}
          placeholder="…or paste a model id"
          onChange={(event) => setManual(event.target.value)}
        />
        <button
          type="button"
          className="btn secondary"
          disabled={busy || manual.trim().length === 0}
          onClick={() => add(manual)}
        >
          Add model
        </button>
      </div>
      {catalogue.length === 0 ? (
        <p className="models-hint">
          The engine has not advertised a pool yet — the shortlist can still be written by id.
        </p>
      ) : null}
      {error === null ? null : (
        <p className="state degraded" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};

/* ---------------------------------------------------------------- */
/* Effort, purposes, advanced                                        */
/* ---------------------------------------------------------------- */

const EffortSection = ({
  models,
  levels,
  onChange,
}: {
  readonly models: ChatModels;
  readonly levels: readonly string[];
  readonly onChange: (models: ChatModels) => Promise<PageActionResult>;
}) => {
  const [note, setNote] = useState<string | null>(null);
  const options = ["", ...levels.filter((level) => level !== models.effort)];
  return (
    <div className="models-effort">
      <p className="models-hint">
        The thinking level a new chat starts on. A session can still change it from the chat's
        thinking selector — that is a journalled setting, never a silent swap.
      </p>
      <label className="page-field">
        <span>Default effort</span>
        <Select
          label="Default effort"
          value={models.effort ?? ""}
          options={options.map((level) => ({
            value: level,
            label: level.length === 0 ? "Engine default" : level,
          }))}
          onChange={(level) => {
            void (async () => {
              const result = await onChange({ ...models, effort: level.length === 0 ? null : level });
              setNote(result.ok ? "Saved." : result.message);
            })();
          }}
        />
      </label>
      {levels.length === 0 ? (
        <p className="models-hint">The engine has not advertised thinking levels yet.</p>
      ) : null}
      {note === null ? null : <p className="state">{note}</p>}
    </div>
  );
};

const PurposesSection = ({
  models,
  catalogue,
  levels,
  onChange,
}: {
  readonly models: ChatModels;
  readonly catalogue: readonly CatalogueModel[];
  readonly levels: readonly string[];
  readonly onChange: (models: ChatModels) => Promise<PageActionResult>;
}) => {
  const [note, setNote] = useState<string | null>(null);
  const modelOptions = [
    { value: "", label: "Engine default" },
    ...catalogue.map((model) => ({ value: model.id, label: model.label })),
    ...models.shortlist
      .filter((entry) => !catalogue.some((model) => model.id === entry.id))
      .map((entry) => ({ value: entry.id, label: entry.label ?? entry.id })),
  ];
  const update = (
    role: keyof ChatModels["purposes"],
    binding: PurposeBinding,
  ): void => {
    void (async () => {
      const next = {
        ...models,
        purposes: { ...models.purposes, [role]: binding },
      };
      const result = await onChange(next);
      setNote(result.ok ? "Saved." : result.message);
    })();
  };
  return (
    <div className="models-purposes">
      <p className="models-hint">
        Where an expert, a skill or an office task takes its model and effort from — not from the
        chat picker.
      </p>
      <table className="models-purpose-table">
        <thead>
          <tr>
            <th scope="col">Purpose</th>
            <th scope="col">Model</th>
            <th scope="col">Effort</th>
          </tr>
        </thead>
        <tbody>
          {PURPOSE_ROLES.map((role) => {
            const binding = bindingOf(models.purposes, role.id);
            return (
              <tr key={role.id}>
                <th scope="row">{role.label}</th>
                <td>
                  <Select
                    label={`${role.label} model`}
                    value={binding.model ?? ""}
                    options={modelOptions}
                    onChange={(model) => update(role.id, { ...binding, model: model || null })}
                  />
                </td>
                <td>
                  <Select
                    label={`${role.label} effort`}
                    value={binding.effort ?? ""}
                    options={[
                      { value: "", label: "Default" },
                      ...levels.map((level) => ({ value: level, label: level })),
                    ]}
                    onChange={(effort) => update(role.id, { ...binding, effort: effort || null })}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {note === null ? null : <p className="state">{note}</p>}
    </div>
  );
};

const AdvancedSection = ({
  advanced,
  onChange,
}: {
  readonly advanced: AdvancedConfig;
  readonly onChange: (advanced: AdvancedConfig) => Promise<PageActionResult>;
}) => {
  const [note, setNote] = useState<string | null>(null);
  // A path is committed on blur, not per keystroke: a config write per
  // character would be a page reload per character.
  const [draft, setDraft] = useState(advanced);
  useEffect(() => setDraft(advanced), [advanced]);
  const save = (next: AdvancedConfig): void => {
    void (async () => {
      const result = await onChange(next);
      setNote(result.ok ? "Saved." : result.message);
    })();
  };
  const field = (
    key: "scratch_dir" | "log_dir" | "session_dir",
    label: string,
    placeholder: string,
  ) => (
    <label className="page-field">
      <span>{label}</span>
      <input
        value={draft[key] ?? ""}
        placeholder={placeholder}
        onChange={(event) => setDraft({ ...draft, [key]: event.target.value || null })}
        onBlur={() => {
          if ((advanced[key] ?? "") !== (draft[key] ?? "")) save(draft);
        }}
      />
    </label>
  );
  return (
    <div className="models-advanced">
      <p className="models-hint">
        All paths are optional and platform-neutral — leave them empty to use the system's own
        temporary, cache and data directories (<code>$TMPDIR</code>, <code>%TEMP%</code>, the
        macOS cache directory). Never a hard-coded <code>/tmp</code>. The session directory is
        honoured when a chat session starts; the scratch and log directories and the trace switch
        are recorded here for the pieces that consume them (side calls, scoped runs).
      </p>
      {field("scratch_dir", "Scratch directory", "system temporary directory")}
      {field("log_dir", "Log directory", "$DATA/cove/logs")}
      {field("session_dir", "Session directory", "$DATA/cove/sessions")}
      <label className="models-check">
        <input
          type="checkbox"
          checked={advanced.engine_trace}
          onChange={(event) => save({ ...advanced, engine_trace: event.target.checked })}
        />
        <span>Keep the engine RPC trace in the log directory</span>
      </label>
      {note === null ? null : <p className="state">{note}</p>}
    </div>
  );
};

/* ---------------------------------------------------------------- */
/* The dialog                                                        */
/* ---------------------------------------------------------------- */

export const ModelsDialog = ({
  general,
  catalogue,
  thinkingLevels,
  initialTab = "providers",
  onPatch,
  onSecretSet,
  onSecretClear,
  onProbe,
  onTest,
  onClose,
}: ModelsDialogProps) => {
  const [tab, setTab] = useState<ModelsTab>(initialTab);
  const [error, setError] = useState<string | null>(null);
  const models = chatModels(general);
  const entries = providerEntries(general);
  const advanced = general.advanced ?? {
    scratch_dir: null,
    log_dir: null,
    session_dir: null,
    engine_trace: false,
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const patch = async (value: ConfigPatch): Promise<PageActionResult> => {
    const result = await onPatch(value);
    setError(result.ok ? null : result.message);
    return result;
  };

  const writeSecrets = async (
    action: () => Promise<PageActionResult>,
  ): Promise<PageActionResult> => {
    const result = await action();
    setError(result.ok ? null : result.message);
    return result;
  };

  return (
    <div className="page-scrim" role="presentation" onClick={onClose}>
      <div
        className="page-dialog models-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Models and providers"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="page-dialog-head">
          <h2>Models &amp; providers</h2>
          <button type="button" className="btn icon" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <nav className="models-tabs" role="tablist" aria-label="Models sections">
          {TABS.map((entry) => (
            <button
              key={entry}
              type="button"
              role="tab"
              aria-selected={tab === entry}
              className={`models-tab${tab === entry ? " is-active" : ""}`}
              onClick={() => setTab(entry)}
            >
              {TAB_LABELS[entry]}
            </button>
          ))}
        </nav>

        <div className="models-body">
          {tab === "providers" ? (
            <ProvidersSection
              entries={entries}
              onChange={(next) => patch({ providers: { entries: next } })}
              onSecretSet={(provider, key) =>
                writeSecrets(() => onSecretSet(provider, key))
              }
              onSecretClear={(provider) => writeSecrets(() => onSecretClear(provider))}
              onProbe={onProbe}
              onTest={onTest}
            />
          ) : null}
          {tab === "chat" ? (
            <ChatModelsSection
              models={models}
              catalogue={catalogue}
              onChange={(next) => patch({ models: next as unknown as ConfigPatch })}
            />
          ) : null}
          {tab === "effort" ? (
            <EffortSection
              models={models}
              levels={thinkingLevels}
              onChange={(next) => patch({ models: next as unknown as ConfigPatch })}
            />
          ) : null}
          {tab === "purposes" ? (
            <PurposesSection
              models={models}
              catalogue={catalogue}
              levels={thinkingLevels}
              onChange={(next) => patch({ models: next as unknown as ConfigPatch })}
            />
          ) : null}
          {tab === "advanced" ? (
            <AdvancedSection
              advanced={advanced}
              onChange={(next) => patch({ advanced: next as unknown as ConfigPatch })}
            />
          ) : null}
        </div>

        {error === null ? null : (
          <p className="state degraded" role="alert">
            {error}
          </p>
        )}
        <footer className="page-dialog-actions">
          <button type="button" className="btn secondary" onClick={onClose}>
            Close
          </button>
        </footer>
      </div>
    </div>
  );
};

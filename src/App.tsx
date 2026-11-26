// The application bootstrap: wire the transport to the composition shell (S29).
//
// Everything the shell renders comes through the typed client; nothing here
// touches the filesystem or the `pi` process. The core resolves the composition
// (`config`) and one workspace's lens-resolved page (`layout`); this component
// fetches both plus each lens widget's view and passes them to the presentational
// shell as props.

import { useEffect, useMemo, useRef, useState } from "react";

import {
  createClient,
  createFixtureTransport,
  selectTransport,
  type Appearance,
  type ChangeSet,
  type ConfigPatch,
  type ConnectionReport,
  type CoveClient,
  type GeneralConfig,
  type LogEntry,
  type ProbeReport,
  type ResolvedComposition,
  type ResolvedPage,
  type ViewSummary,
  type WorkspaceSummary,
} from "./client";
import type { TestOutcome, ProbeOutcome } from "./shell/ModelsDialog";
import { modelLabel } from "./engine/chat-state";
import { AppShell, type ReviewAction } from "./shell/Shell";
import type { PageActionResult, PageDraft } from "./shell/PageDialog";
import { useEngineSession } from "./engine/useEngineSession";
import { standaloneFixtures } from "./dev/fixtures";
import { applyAppearance, nextAppearance } from "./shell/appearance";
import {
  activeWorkspace,
  collectWidgets,
  defaultComposition,
  defaultPage,
  effectiveFocus,
  structuralPage,
  workspaceSummaries,
} from "./shell/layout";
import { classifyView, type LensState } from "./views/lens-state";

/**
 * The chat is not pointed at a directory (owner, 2026-11-17): a launch starts
 * with no focus at all. A directory is only ever resolved when the owner asks
 * for one explicitly (`?focus=/path`), never from a remembered value.
 */
const initialFocus = (): string => {
  if (typeof window === "undefined") return "";
  const fromQuery = new URLSearchParams(window.location.search).get("focus");
  if (fromQuery !== null && fromQuery.length > 0) return fromQuery;
  // A remembered focus is deliberately ignored: the chat is not bound to a
  // directory unless the query asks for one.
  return "";
};

/** The first pending change set is the active task until the user picks one. */
const firstPending = (sets: readonly ChangeSet[]): ChangeSet | null =>
  sets.find((s) => s.state === "proposed" || s.state === "approved") ?? sets[0] ?? null;

/** Standalone frontend mode: `?fixtures` in the URL, or `VITE_COVE_FIXTURES=1`. */
const fixtureMode = (): boolean => {
  if (import.meta.env.VITE_COVE_FIXTURES === "1") return true;
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).has("fixtures");
};

export const App = () => {
  const client: CoveClient = useMemo(
    () =>
      createClient(
        fixtureMode() ? createFixtureTransport(standaloneFixtures()) : selectTransport(),
        initialFocus(),
      ),
    [],
  );

  const [composition, setComposition] = useState<ResolvedComposition>(defaultComposition());
  const [page, setPage] = useState<ResolvedPage>(defaultPage());
  const [workspaces, setWorkspaces] = useState<readonly WorkspaceSummary[]>([]);
  const [lensStates, setLensStates] = useState<Readonly<Record<string, LensState>>>({});
  const [appearance, setAppearance] = useState<Appearance>("system");
  const [provider, setProvider] = useState<{ engine?: string | null; model?: string | null }>({});
  const [general, setGeneral] = useState<GeneralConfig | null>(null);
  const [warnings, setWarnings] = useState<readonly string[]>([]);
  const [views, setViews] = useState<readonly ViewSummary[]>([]);
  const [changeSets, setChangeSets] = useState<readonly ChangeSet[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeFileIndex, setActiveFileIndex] = useState(0);
  const [log, setLog] = useState<readonly LogEntry[]>([]);
  const [runState, setRunState] = useState("Idle");
  const pageRequest = useRef(0);

  const activeChangeSet = changeSets.find((s) => s.id === activeId) ?? null;

  // One global chat session for the app's lifetime. It runs in Cove's neutral
  // chat folder, so switching pages never restarts it (chat-first shell).
  const chat = useEngineSession(client);

  const refreshChanges = async (): Promise<void> => {
    const result = await client.changesList();
    if (!result.ok) {
      setRunState("Degraded");
      return;
    }
    setChangeSets(result.value);
    setActiveId((current) => current ?? firstPending(result.value)?.id ?? null);
  };

  const refreshLog = async (): Promise<void> => {
    const result = await client.log();
    if (result.ok) setLog(result.value);
  };

  const refreshViews = async (): Promise<void> => {
    const result = await client.views();
    if (result.ok) setViews(result.value);
  };

  /** Load a workspace's lens-resolved page and every lens widget's view. */
  const loadPage = async (comp: ResolvedComposition, workspaceId: string): Promise<void> => {
    const id = ++pageRequest.current;
    // A binding with no directory is the normal cold start: chat + an empty
    // context list. There is nothing to resolve, so skip `layout` and every
    // lens call — and never surface a warning for it.
    const workspace = activeWorkspace(comp, workspaceId);
    const focus = workspace?.focus ?? "";
    if (focus.length === 0) {
      setPage(structuralPage(comp, workspaceId));
      setLensStates({});
      return;
    }

    const result = await client.layout(workspaceId);
    const resolved = result.ok
      ? result.value
      : structuralPage(comp, workspaceId);

    const widgets = collectWidgets(resolved.layout);
    const cache = new Map<string, LensState>();
    const states: Record<string, LensState> = {};
    for (const widget of widgets) {
      if (widget.lens === undefined || widget.lens === null) continue;
      if (widget.resolved_lens === null) continue; // the typed empty view
      const lens = widget.resolved_lens ?? widget.lens;
      const focus = effectiveFocus(widget, resolved);
      const key = `${focus}\u0000${lens}`;
      let state = cache.get(key);
      if (state === undefined) {
        const rendered = await client.lensRender(focus, lens);
        state = rendered.ok
          ? classifyView(rendered.value)
          : { kind: "error", focus, message: rendered.error.message };
        cache.set(key, state);
      }
      states[widget.id] = state;
    }

    if (id !== pageRequest.current) return;
    setPage(resolved);
    if (!result.ok) {
      setWarnings((current) => [...current, `Layout could not be resolved: ${result.error.message}`]);
    }
    setLensStates(states);
  };

  useEffect(() => {
    void (async () => {
      const config = await client.config();
      let comp = defaultComposition();
      if (config.ok) {
        comp = config.value.layout;
        setAppearance(config.value.general.defaults.appearance);
        setProvider(config.value.general.providers);
        setGeneral(config.value.general);
        setWarnings(config.value.warnings);
      } else {
        setWarnings([`Configuration could not be resolved: ${config.error.message}`]);
      }
      setComposition(comp);
      setWorkspaces(workspaceSummaries(comp));
      await refreshChanges();
      await refreshLog();
      await refreshViews();
      await loadPage(comp, comp.active);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    applyAppearance(appearance);
  }, [appearance]);

  /**
   * Apply a fresh resolved configuration. `openId` is the page to open after a
   * page-manager write; when it is gone, or when the current page no longer
   * exists, the shell falls back to `home`. The chat session is never touched.
   */
  const applyConfig = async (
    config: { readonly layout: ResolvedComposition; readonly warnings: readonly string[] },
    openId?: string,
  ): Promise<void> => {
    const comp = config.layout;
    setComposition(comp);
    setWorkspaces(workspaceSummaries(comp));
    setWarnings(config.warnings);
    const current = page.workspace.id;
    const target =
      openId !== undefined && comp.workspaces.some((workspace) => workspace.id === openId)
        ? openId
        : comp.workspaces.some((workspace) => workspace.id === current)
          ? current
          : comp.workspaces.some((workspace) => workspace.id === "home")
            ? "home"
            : comp.active;
    await loadPage(comp, target);
  };

  /** Refetch `config()` after a layout write and update the rail + active page. */
  const reloadConfig = async (openId?: string): Promise<void> => {
    const result = await client.config();
    if (!result.ok) {
      setWarnings((current) => [
        ...current,
        `Configuration could not be reloaded: ${result.error.message}`,
      ]);
      return;
    }
    await applyConfig(result.value, openId);
    await refreshViews();
  };

  const failure = (message: string): PageActionResult => ({ ok: false, message });

  const onAddPage = async (draft: PageDraft): Promise<PageActionResult> => {
    const known = new Set(composition.workspaces.map((workspace) => workspace.id));
    const result = await client.bindingAdd({
      title: draft.title,
      dir: draft.dir,
      ...(draft.view.length > 0 ? { view: draft.view } : {}),
    });
    if (!result.ok) return failure(result.error.message);
    const added = result.value.layout.workspaces.find(
      (workspace) => !known.has(workspace.id),
    )?.id;
    await reloadConfig(added);
    return { ok: true };
  };

  const onUpdatePage = async (id: string, draft: PageDraft): Promise<PageActionResult> => {
    const result = await client.bindingUpdate(id, {
      title: draft.title,
      dir: draft.dir,
      ...(draft.view.length > 0 ? { view: draft.view } : {}),
    });
    if (!result.ok) return failure(result.error.message);
    await reloadConfig(id);
    return { ok: true };
  };

  const onRemovePage = async (id: string): Promise<PageActionResult> => {
    const result = await client.bindingRemove(id);
    if (!result.ok) return failure(result.error.message);
    // `reloadConfig` falls back to `home` when the removed page was active.
    await reloadConfig();
    return { ok: true };
  };

  const onPickFolder = async (start?: string): Promise<string | null> => {
    const result = await client.pickFolder(start);
    if (!result.ok) {
      setRunState("Folder picker unavailable");
      return null;
    }
    return result.value;
  };

  const onSelectWorkspace = (id: string): void => {
    void loadPage(composition, id);
  };

  /** Apply the next appearance immediately, then persist it. A failed save
   * restores the previous choice and reports it in the status bar — never a
   * silent divergence between the window and `config.json`. */
  const onAppearance = (): void => {
    const previous = appearance;
    const next = nextAppearance(previous);
    setAppearance(next);
    void (async () => {
      const result = await client.setAppearance(next);
      if (result.ok) return;
      setAppearance(previous);
      setRunState("Appearance not saved");
      setWarnings((current) => [
        ...current,
        `Appearance could not be saved: ${result.error.message}`,
      ]);
    })();
  };

  const onSelectChangeSet = (id: string): void => {
    setActiveId(id);
    setActiveFileIndex(0);
  };

  const onReview = (action: ReviewAction, id: string): void => {
    void (async () => {
      setRunState(`${action[0]?.toUpperCase() ?? ""}${action.slice(1)}…`);
      const result =
        action === "approve"
          ? await client.changesApprove(id)
          : action === "reject"
            ? await client.changesReject(id)
            : action === "apply"
              ? await client.changesApply(id)
              : await client.changesRevert(id);
      setRunState(result.ok ? "Idle" : "Failed");
      await refreshChanges();
      await refreshLog();
    })();
  };

  /**
   * Write a partial configuration patch (the Models surface) and adopt the
   * resolved result. A failed write changes nothing locally — the dialog shows
   * the typed message and the previous configuration stays in force.
   */
  const onPatchConfig = async (patch: ConfigPatch): Promise<PageActionResult> => {
    const result = await client.configSet(patch);
    if (!result.ok) return failure(result.error.message);
    // The surface patches providers/models/advanced only, so the composition
    // and the resolved page are untouched: adopt the general config without
    // reloading the workspace (a reload per write would be a visible flicker).
    setGeneral(result.value.general);
    setProvider(result.value.general.providers);
    setWarnings(result.value.warnings);
    return { ok: true };
  };

  const onSecretSet = async (providerId: string, key: string): Promise<PageActionResult> => {
    const result = await client.secretSet(providerId, key);
    return result.ok ? { ok: true } : failure(result.error.message);
  };

  const onSecretClear = async (providerId: string): Promise<PageActionResult> => {
    const result = await client.secretClear(providerId);
    return result.ok ? { ok: true } : failure(result.error.message);
  };

  const onModelsProbe = async (providerId: string): Promise<ProbeOutcome> => {
    const result = await client.modelsProbe(providerId);
    if (!result.ok) return { ok: false, message: result.error.message };
    const report: ProbeReport = result.value;
    return { ok: true, report };
  };

  const onModelsTest = async (providerId: string): Promise<TestOutcome> => {
    const result = await client.modelsTest(providerId);
    if (!result.ok) return { ok: false, message: result.error.message };
    const report: ConnectionReport = result.value;
    return { ok: true, report };
  };

  const catalogue = chat.state.models.map((model) => ({
    id: model.id,
    label: modelLabel(model),
  }));

  const onCapture = async (text: string): Promise<void> => {
    const name = `capture-${new Date().toISOString().slice(0, 10)}`;
    const result = await client.todoNew(name, text);
    setRunState(result.ok ? "Captured" : "Capture failed");
    await refreshLog();
  };

  return (
    <AppShell
      page={page}
      workspaces={workspaces}
      views={views}
      onAddPage={onAddPage}
      onUpdatePage={onUpdatePage}
      onRemovePage={onRemovePage}
      onPickFolder={onPickFolder}
      officeRoot={client.officeRoot}
      client={client}
      changeSets={changeSets}
      activeChangeSet={activeChangeSet}
      activeFileIndex={activeFileIndex}
      log={log}
      runState={runState}
      warnings={warnings}
      provider={provider}
      chat={chat}
      lensStates={lensStates}
      onSelectWorkspace={onSelectWorkspace}
      appearance={appearance}
      onAppearance={onAppearance}
      onSelectChangeSet={onSelectChangeSet}
      onReview={onReview}
      onSelectFile={setActiveFileIndex}
      onCapture={onCapture}
      general={general}
      catalogue={catalogue}
      thinkingLevels={chat.state.thinkingLevels}
      onPatchConfig={onPatchConfig}
      onSecretSet={onSecretSet}
      onSecretClear={onSecretClear}
      onModelsProbe={onModelsProbe}
      onModelsTest={onModelsTest}
    />
  );
};

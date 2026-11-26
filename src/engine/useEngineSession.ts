// `useEngineSession` — the live chat session behind the ChatWidget (S31).
//
// The hook owns the lifecycle that must never leak into a view: it subscribes
// to the transport's typed engine stream, starts **one global session** in
// Cove's neutral chat folder, resumes that folder's most recent stored session,
// asks for the model/thinking/accounting state and sends RPC *commands* through
// the capability. Switching pages never restarts or replaces it. It parses
// nothing: every engine record arrives as an `EngineEvent` and is reduced by
// `chat-state`.
//
// A transport without the session capability (HTTP today, fixtures in the
// standalone harness) degrades to the existing one-shot `ask` with an inline
// notice — the widget never crashes for want of a stream.

import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import {
  hasEngineSession,
  type ContextItem,
  type CoveClient,
  type EngineEvent,
  type EngineSessionCapability,
  type GlobalContextInfo,
  type Result,
  type ToolPolicy,
} from "../client";
import {
  initialChatState,
  reduceChatAction,
  type ChatModel,
  type ChatState,
  type ContextAttachment,
} from "./chat-state";
import { contextItemKey } from "./context";

type EngineResponse = Extract<EngineEvent, { event: "response" }>;

/** What the ChatWidget consumes — all state, no transport. */
export interface EngineChat {
  readonly state: ChatState;
  /** Send a prompt on the live session (or one-shot `ask` when degraded). */
  readonly send: (prompt: string) => void;
  /** The owner-authored global context, loaded at session start. */
  readonly globalContext?: GlobalContextInfo | null;
  /** Re-read the global context after the owner edits it. */
  readonly reloadGlobal?: () => Promise<void>;
  readonly setModel: (model: ChatModel) => void;
  readonly setThinking: (level: string) => void;
  readonly stop: () => void;
  /** Attach an explicit context item — the next prompt carries exactly these. */
  readonly attach: (item: ContextItem) => void;
  /**
   * Switch an *initial* (global) chip on or off before the first prompt. Off
   * means the block is not injected; switching it back on only re-adds a draft.
   */
  readonly toggleInitial?: (key: string) => void;
  readonly detach: (id: string) => void;
  /** Add an assistant message without asking the engine (clarification/confirmation). */
  readonly announce: (text: string) => void;
  /** A non-fatal status line, for an action the session cannot perform yet. */
  readonly notify?: (text: string | null) => void;
  /** Read a document for the read-only viewer (bounded by the core). */
  readonly readDocument: (path: string) => Promise<Result<string>>;
  /** Resume a stored global session (switch, then load its transcript). */
  readonly switchSession: (path: string) => void;
  /** Start a fresh conversation in the same engine process. */
  readonly newChat: () => void;
  /** Re-read the global session list. */
  readonly refreshSessions: () => Promise<void>;
}

/**
 * Chat start-up policy (owner, 2026-11-17): the panel starts **empty** — no
 * resumed session, no global context, no initial instructions. The core keeps
 * both features; the client simply does not apply them. Flip this to `false`
 * to restore auto-resume and the global block.
 */
const CHAT_STARTS_EMPTY = true;

/** How long a correlated RPC request may wait for its response. */
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * The live chat runs **read-only** (S33): attached context is untrusted data, so
 * the session must not gain shell, filesystem or network tools from it. The
 * policy is enforced by the engine process flags through the core transport —
 * it is a visible opt-in, not a hidden prompt default. Enabling tools requires
 * the action broker (S12).
 */
const CHAT_TOOL_POLICY: ToolPolicy = { mode: "read-only" };

/** Pick the newest stored session in the chat folder, ignoring the one just opened. */
const newestStoredSession = (
  sessions: readonly { readonly path: string; readonly modified_ms?: number }[],
  currentFile: string | null,
): { readonly path: string } | null => {
  const candidates = sessions.filter((session) => session.path !== currentFile);
  if (candidates.length === 0) return null;
  return [...candidates].sort(
    (a, b) => (b.modified_ms ?? 0) - (a.modified_ms ?? 0),
  )[0] ?? null;
};

export const useEngineSession = (client: CoveClient): EngineChat => {
  const [state, dispatch] = useReducer(reduceChatAction, initialChatState);
  const [globalContext, setGlobalContext] = useState<GlobalContextInfo | null>(null);

  const capability = useRef<EngineSessionCapability | null>(null);
  // The global block is injected once, at the start of a new session. A
  // resumed session already contains whatever it was started with.
  const globalInjected = useRef(false);
  const connected = useRef(false);
  const degraded = useRef(false);
  const requestCounter = useRef(0);
  const pending = useRef(new Map<string, (response: EngineResponse) => void>());
  // The reducer owns attachments; `send` reads the current list without
  // re-subscribing the session effect on every chip change.
  const attachments = useRef<readonly ContextAttachment[]>([]);
  attachments.current = state.attachments;
  // Initial (global) context the owner switched off before the first prompt.
  const disabledInitial = useRef<readonly string[]>([]);
  disabledInitial.current = state.disabledInitial;

  /** Correlate one RPC command with its typed `response` event. */
  const request = useCallback(
    (command: Record<string, unknown>): Promise<EngineResponse | null> => {
      const session = capability.current;
      if (session === null) return Promise.resolve(null);
      const id = `cove-${++requestCounter.current}`;
      return new Promise<EngineResponse | null>((resolve) => {
        const timer = setTimeout(() => {
          pending.current.delete(id);
          resolve(null);
        }, REQUEST_TIMEOUT_MS);
        pending.current.set(id, (response) => {
          clearTimeout(timer);
          pending.current.delete(id);
          resolve(response);
        });
        void session.piSend(JSON.stringify({ ...command, id })).then((sent) => {
          if (sent.ok) return;
          clearTimeout(timer);
          pending.current.delete(id);
          dispatch({ type: "notice", notice: sent.error.message });
          resolve(null);
        });
      });
    },
    [],
  );

  const refreshSessions = useCallback(async (): Promise<void> => {
    const stored = await client.sessions();
    if (stored.ok) dispatch({ type: "sessions", sessions: stored.value });
  }, [client]);

  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    dispatch({ type: "reset" });
    capability.current = null;
    connected.current = false;
    degraded.current = false;
    globalInjected.current = false;
    if (CHAT_STARTS_EMPTY) {
      // No initial instructions: the panel shows no initial context at all.
      setGlobalContext(null);
    } else {
      void client.globalContext().then((loaded) => {
        if (!cancelled) setGlobalContext(loaded.ok ? loaded.value : null);
      });
    }

    const handleEvent = (event: EngineEvent): void => {
      if (event.event === "response" && event.id !== null) {
        const resolve = pending.current.get(event.id);
        if (resolve !== undefined) resolve(event);
      }
      dispatch({ type: "event", event });
      if (event.event === "agent-settled") {
        void request({ type: "get_session_stats" });
        void refreshSessions();
      }
    };

    const start = async (): Promise<void> => {
      const transport = client.engineSession();
      if (transport === null || !hasEngineSession(transport)) {
        degraded.current = true;
        dispatch({
          type: "notice",
          notice:
            "Live engine streaming is unavailable on this transport — replies use the one-shot engine.",
        });
        return;
      }

      const [dir, sessionDirResult, configResult] = await Promise.all([
        client.chatDir(),
        client.sessionsDir(),
        client.config(),
      ]);
      if (cancelled) return;
      const chatDir = dir.ok ? dir.value : null;
      const sessionDir = sessionDirResult.ok ? sessionDirResult.value : null;
      // The remembered pick wins; the configured shortlist default is the
      // fallback (S49 — the shortlist is the product's offer, not discovery).
      const configured = configResult.ok ? configResult.value.general : null;
      const remembered = configured?.providers.model ?? "";
      const preferredDefault = configured?.models?.default ?? "";
      const savedModel = remembered.length > 0 ? remembered : preferredDefault.length > 0 ? preferredDefault : null;
      // The global effort default; a session can still change it in the widget.
      const configuredEffort = configured?.models?.effort ?? null;
      if (!dir.ok) {
        dispatch({
          type: "notice",
          notice: `The chat folder could not be resolved (${dir.error.message}); using the transport default.`,
        });
      }
      if (!sessionDirResult.ok) {
        dispatch({
          type: "notice",
          notice: `The chat history folder could not be resolved (${sessionDirResult.error.message}); the engine's own session store is used.`,
        });
      }

      const subscription = await client.subscribe("event", handleEvent);
      if (cancelled) {
        if (subscription.ok) subscription.value();
        return;
      }
      if (!subscription.ok) {
        degraded.current = true;
        dispatch({
          type: "notice",
          notice: `The engine stream could not be opened (${subscription.error.message}); replies use the one-shot engine.`,
        });
        return;
      }
      unsubscribe = subscription.value;

      const started = await transport.piStart({
        cwd: chatDir,
        model: savedModel,
        remote: null,
        toolPolicy: CHAT_TOOL_POLICY,
        loadContextFiles: false,
        sessionDir,
      });
      if (cancelled) return;
      if (!started.ok) {
        dispatch({
          type: "notice",
          notice: `The engine session could not start: ${started.error.message}`,
        });
        return;
      }

      capability.current = transport;
      connected.current = true;
      dispatch({ type: "connected" });

      // The conversation lives in the neutral chat folder. `CHAT_STARTS_EMPTY`
      // keeps the panel blank on launch: the session list is read for the
      // picker, but nothing is resumed into the view.
      const current = await request({ type: "get_state" });
      const currentFile =
        current !== null && typeof current.data === "object" && current.data !== null
          ? (current.data as { sessionFile?: unknown }).sessionFile
          : null;
      // One global history: the newest stored session is resumed. The session
      // process just created its own (possibly empty) file, so exclude it.
      const stored = await client.sessions();
      if (!cancelled && stored.ok) {
        dispatch({ type: "sessions", sessions: stored.value });
        const latest = CHAT_STARTS_EMPTY
          ? null
          : newestStoredSession(
              stored.value,
              typeof currentFile === "string" ? currentFile : null,
            );
        if (latest !== null) {
          await request({ type: "switch_session", sessionPath: latest.path });
          if (cancelled) return;
          const messages = await request({ type: "get_messages" });
          if (cancelled) return;
          const data =
            messages !== null && typeof messages.data === "object" && messages.data !== null
              ? (messages.data as { messages?: unknown })
              : null;
          globalInjected.current =
            Array.isArray(data?.messages) && data.messages.length > 0;
        } else {
          globalInjected.current = false;
        }
      }

      // The global effort default, applied once at session start. The change is
      // the same journalled `set_thinking_level` a manual pick sends.
      if (configuredEffort !== null && configuredEffort.length > 0) {
        await request({ type: "set_thinking_level", level: configuredEffort });
      }

      // The session state, selectors and accounting footer.
      await request({ type: "get_state" });
      if (cancelled) return;
      await request({ type: "get_available_models" });
      if (cancelled) return;
      await request({ type: "get_available_thinking_levels" });
      if (cancelled) return;
      await request({ type: "get_session_stats" });
      if (cancelled) return;
      await client.sessions().then((latest) => {
        if (!cancelled && latest.ok) {
          dispatch({ type: "sessions", sessions: latest.value });
        }
      });
    };

    void start();

    return () => {
      cancelled = true;
      capability.current = null;
      connected.current = false;
      for (const resolve of pending.current.values()) resolve({ event: "response", raw: null, id: null, command: null, success: false, data: null, error: "session closed" });
      pending.current.clear();
      if (unsubscribe !== null) unsubscribe();
      // Stopping an already-dead session is harmless (the core ignores it).
      void transportStop(client);
    };
    // One session for the app's lifetime: only a changed client reconnects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  const send = useCallback(
    (prompt: string): void => {
      const text = prompt.trim();
      if (text.length === 0) return;
      // Read the pending chips *before* dispatching: sending consumes them into
      // the message, and this is the exact set the prompt must carry.
      const items = attachments.current.map((attachment) => attachment.item);
      dispatch({ type: "user", text });

      // The global block is injected once, and only if its chip was not
      // switched off in the initial set before the first prompt.
      // (kept for the non-empty-start policy)
      const globalOff =
        globalContext !== null &&
        disabledInitial.current.includes(
          contextItemKey({ kind: "file", path: globalContext.path }),
        );
      const includeGlobal =
        !CHAT_STARTS_EMPTY && !globalInjected.current && text.length > 0 && !globalOff;
      const session = capability.current;
      if (session === null || !connected.current) {
        if (degraded.current) {
          const reply =
            items.length === 0
              ? client.ask(text, includeGlobal)
              : client.askWithContext(text, items, includeGlobal);
          void reply.then((result) => {
            if (result.ok && includeGlobal) globalInjected.current = true;
            dispatch({
              type: "fallback-reply",
              text: result.ok
                ? result.value.response
                : `Assistant unavailable: ${result.error.message}`,
            });
          });
          return;
        }
        dispatch({ type: "notice", notice: "The engine session is not connected yet." });
        return;
      }

      // One assembly path: the core reads the referenced content, labels it and
      // renders the message. The web sends items, never a prompt string, and the
      // global chat carries only those items — never an implicit Office base.
      void session.piPrompt(text, items, includeGlobal).then((sent) => {
        if (sent.ok && includeGlobal) globalInjected.current = true;
        if (!sent.ok) {
          dispatch({ type: "notice", notice: sent.error.message });
        }
      });
    },
    [client],
  );

  const setModel = useCallback(
    (model: ChatModel): void => {
      if (capability.current === null) return;
      dispatch({ type: "setting", key: "model", value: model.name ?? model.id });
      void request({ type: "set_model", provider: model.provider, modelId: model.id }).then(
        (response) => {
          if (response === null || response.success === false) return;
          // Remember the pick for the next app start and every new chat. A
          // failed preference write does not change the live session's model;
          // report it instead of silently losing the choice.
          void client.setModelPreference(model.provider, model.id).then((saved) => {
            if (!saved.ok) {
              dispatch({
                type: "notice",
                notice: `Model preference could not be saved: ${saved.error.message}`,
              });
            }
          });
        },
      );
    },
    [client, request],
  );

  const setThinking = useCallback(
    (level: string): void => {
      if (capability.current === null) return;
      dispatch({ type: "setting", key: "thinking", value: level });
      void request({ type: "set_thinking_level", level });
    },
    [request],
  );

  const stop = useCallback((): void => {
    void transportStop(client);
  }, [client]);

  const attach = useCallback((item: ContextItem): void => {
    dispatch({ type: "attach", item });
  }, []);

  const toggleInitial = useCallback((key: string): void => {
    dispatch({ type: "toggle-initial", key });
  }, []);

  const detach = useCallback((id: string): void => {
    dispatch({ type: "detach", id });
  }, []);

  const reloadGlobal = useCallback(async (): Promise<void> => {
    const loaded = await client.globalContext();
    setGlobalContext(loaded.ok ? loaded.value : null);
  }, [client]);

  const announce = useCallback((text: string): void => {
    dispatch({ type: "announce", text });
  }, []);

  const notify = useCallback((text: string | null): void => {
    dispatch({ type: "notice", notice: text });
  }, []);

  const readDocument = useCallback(
    (path: string): Promise<Result<string>> => client.readText(path),
    [client],
  );

  const switchSession = useCallback(
    (path: string): void => {
      void (async () => {
        const switched = await request({ type: "switch_session", sessionPath: path });
        if (switched === null || !switched.success) {
          dispatch({
            type: "notice",
            notice: switched?.error ?? "The stored chat could not be resumed.",
          });
          return;
        }
        dispatch({ type: "clear-conversation" });
        await request({ type: "get_messages" });
        await request({ type: "get_state" });
        await request({ type: "get_session_stats" });
        globalInjected.current = true;
        await refreshSessions();
      })();
    },
    [request, refreshSessions],
  );

  const newChat = useCallback(
    (): void => {
      void (async () => {
        await request({ type: "new_session" });
        dispatch({ type: "clear-conversation" });
        globalInjected.current = false;
        await request({ type: "get_state" });
        await request({ type: "get_session_stats" });
        await refreshSessions();
      })();
    },
    [request, refreshSessions],
  );

  return {
    state,
    send,
    globalContext,
    reloadGlobal,
    setModel,
    setThinking,
    stop,
    attach,
    toggleInitial,
    detach,
    announce,
    notify,
    readDocument,
    switchSession,
    newChat,
    refreshSessions,
  };
};

/** Stop the live session through the capability, when the transport has one. */
const transportStop = async (client: CoveClient): Promise<void> => {
  const transport = client.engineSession();
  if (transport !== null && hasEngineSession(transport)) {
    await transport.piStop();
  }
};


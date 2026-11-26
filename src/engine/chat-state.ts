// The chat model — a pure reduction of the engine's typed event stream.
//
// The widget never parses RPC. It receives `EngineEvent`s from the transport
// seam (S31, note 2026-10-29-01) and this module turns them into the small,
// renderable chat state: messages, thinking blocks, tool calls, the session
// model/thinking selection and the accounting footer.
//
// `reduceEngineEvent` is pure and deterministic (ids derive from the current
// list length), so `EngineEvent[] → chat state` is unit-testable without a
// transport. RPC *commands* are sent by the hook; command *responses* arrive as
// typed `response` events and are reduced here too.

import type { ContextItem, EngineEvent, SessionInfo } from "../client/protocol";
import { contextItemKey } from "./context";

export interface ChatModel {
  readonly id: string;
  readonly name?: string | null;
  readonly provider: string;
  readonly reasoning?: boolean;
}

export interface ChatTool {
  readonly id: string;
  readonly name: string;
  readonly args: unknown;
  readonly status: "running" | "done" | "error";
  readonly partial: unknown;
  readonly result: unknown;
  /** Streamed shell output (`bash_execution_update`), when present. */
  readonly output: string;
}

export interface ChatMessage {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly thinking: string;
  readonly tools: readonly ChatTool[];
  readonly streaming: boolean;
  /**
   * Internal lanes of an assistant turn. `thinking` is one lane (the model's
   * private reasoning); a multi-perspective analysis is the same shape with
   * several labelled lanes. Empty means the turn had no internal work.
   */
  readonly threads?: readonly { readonly id: string; readonly label: string; readonly text: string }[];
  readonly error?: string | null;
  /**
   * The explicit context this message was sent with (S32). Context is
   * **per message**: sending moves the pending chips onto the user turn, so the
   * transcript shows exactly what each prompt carried.
   */
  readonly context?: readonly ContextAttachment[];
}

export interface ChatUsage {
  readonly input: number;
  readonly output: number;
  readonly cache_read: number;
  readonly cache_write: number;
  readonly total_tokens: number;
  readonly cost_total: number;
}

export interface ContextWindowUsage {
  readonly tokens: number;
  readonly contextWindow: number;
  readonly percent: number;
}

/** One explicit context chip the user attached to the session (S32). */
export interface ContextAttachment {
  readonly id: string;
  readonly item: ContextItem;
}

/** One recorded change to the session's settings — part of the session journal. */
export interface SettingEntry {
  readonly id: string;
  readonly key: "model" | "thinking";
  readonly value: string;
  /** User turn the change landed on; `0` means before the first prompt. */
  readonly turn: number;
}

export interface ChatSessionInfo {
  readonly file?: string | null;
  readonly id?: string | null;
  readonly name?: string | null;
  readonly messageCount?: number | null;
}

export interface ChatState {
  /** A live session process is attached. */
  readonly connected: boolean;
  /** The agent is running (between `agent_start` and `agent_settled`). */
  readonly streaming: boolean;
  readonly messages: readonly ChatMessage[];
  readonly models: readonly ChatModel[];
  readonly model: ChatModel | null;
  readonly thinkingLevel: string | null;
  readonly thinkingLevels: readonly string[];
  readonly usage: ChatUsage | null;
  readonly contextWindow: ContextWindowUsage | null;
  readonly session: ChatSessionInfo | null;
  /** The global chat history, newest first (the history widget's source). */
  readonly sessions: readonly SessionInfo[];
  /**
   * The **draft** context: chips added since the last send. They are not part
   * of the session's context until the prompt carrying them is sent (the widget
   * renders them in the "fresh" colour). Sending commits them to the message.
   */
  readonly attachments: readonly ContextAttachment[];
  /**
   * Settings changes, in order. The session is a journal: a model or thinking
   * change is an event like any other, and the context ledger is a filtered
   * view of that same log (owner, 2026-11-02).
   */
  readonly settings: readonly SettingEntry[];
  /**
   * Keys of the **initial** context (the global block) switched off before the
   * first prompt. The chip never leaves the top section — it dims — and
   * switching it back on adds a *draft* to the bottom section instead of
   * restoring it (owner, 2026-11-02). Locked once a message exists.
   */
  readonly disabledInitial: readonly string[];
  /** Monotonic id source for attachments (keeps chip keys stable on removal). */
  readonly attachSeq: number;
  /** Non-fatal session note (fallback transport, exit, pending approval). */
  readonly notice: string | null;
  /** The last fatal protocol/session error shown in the conversation. */
  readonly error: string | null;
  readonly lastStderr: string | null;
}

export type ChatAction =
  | { readonly type: "event"; readonly event: EngineEvent }
  | { readonly type: "user"; readonly text: string }
  | { readonly type: "fallback-reply"; readonly text: string }
  | { readonly type: "connected" }
  | { readonly type: "notice"; readonly notice: string | null }
  | { readonly type: "attach"; readonly item: ContextItem }
  | { readonly type: "toggle-initial"; readonly key: string }
  | { readonly type: "setting"; readonly key: "model" | "thinking"; readonly value: string }
  | { readonly type: "open-session"; readonly path: string }
  | { readonly type: "detach"; readonly id: string }
  | { readonly type: "announce"; readonly text: string }
  | { readonly type: "sessions"; readonly sessions: readonly SessionInfo[] }
  | { readonly type: "clear-conversation" }
  | { readonly type: "reset" };

export const initialChatState: ChatState = {
  connected: false,
  streaming: false,
  messages: [],
  models: [],
  model: null,
  thinkingLevel: null,
  thinkingLevels: [],
  usage: null,
  contextWindow: null,
  session: null,
  sessions: [],
  attachments: [],
  attachSeq: 0,
  settings: [],
  disabledInitial: [],
  notice: null,
  error: null,
  lastStderr: null,
};

/* ------------------------------------------------------------------ */
/* Defensive shape readers (typed `data` is `unknown` on the wire)     */
/* ------------------------------------------------------------------ */

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;

const asString = (value: unknown): string | null =>
  typeof value === "string" ? value : null;

const asNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const asBoolean = (value: unknown): boolean | null =>
  typeof value === "boolean" ? value : null;

/** `get_available_models` / `set_model` — a full model object. */
const readModel = (value: unknown): ChatModel | null => {
  const record = asRecord(value);
  if (record === null) return null;
  const id = asString(record.id);
  const provider = asString(record.provider);
  if (id === null || provider === null) return null;
  return {
    id,
    provider,
    name: asString(record.name),
    reasoning: asBoolean(record.reasoning) ?? undefined,
  };
};

const readSessionStats = (
  data: unknown,
): {
  readonly usage: ChatUsage | null;
  readonly contextWindow: ContextWindowUsage | null;
} => {
  const record = asRecord(data);
  if (record === null) return { usage: null, contextWindow: null };
  const tokens = asRecord(record.tokens);
  const window = asRecord(record.contextUsage);
  const usage: ChatUsage | null =
    tokens === null
      ? null
      : {
          input: asNumber(tokens.input) ?? 0,
          output: asNumber(tokens.output) ?? 0,
          cache_read: asNumber(tokens.cacheRead) ?? 0,
          cache_write: asNumber(tokens.cacheWrite) ?? 0,
          total_tokens: asNumber(tokens.total) ?? 0,
          cost_total: asNumber(record.cost) ?? 0,
        };
  const contextWindow: ContextWindowUsage | null =
    window === null
      ? null
      : {
          tokens: asNumber(window.tokens) ?? 0,
          contextWindow: asNumber(window.contextWindow) ?? 0,
          percent: asNumber(window.percent) ?? 0,
        };
  return { usage, contextWindow };
};

/* ------------------------------------------------------------------ */
/* Message helpers                                                     */
/* ------------------------------------------------------------------ */

const blankAssistant = (index: number): ChatMessage => ({
  id: `assistant-${index}`,
  role: "assistant",
  text: "",
  thinking: "",
  tools: [],
  streaming: true,
});

/**
 * The assistant message a delta belongs to: the last one while it is still
 * streaming, otherwise a fresh one. There is never more than one live
 * assistant message per agent run.
 */
const ensureAssistant = (
  messages: readonly ChatMessage[],
): { readonly messages: readonly ChatMessage[]; readonly index: number } => {
  const last = messages[messages.length - 1];
  if (last !== undefined && last.role === "assistant" && last.streaming) {
    return { messages, index: messages.length - 1 };
  }
  return { messages: [...messages, blankAssistant(messages.length)], index: messages.length };
};

const updateAssistant = (
  messages: readonly ChatMessage[],
  index: number,
  update: (message: ChatMessage) => ChatMessage,
): readonly ChatMessage[] =>
  messages.map((message, at) => (at === index ? update(message) : message));

const finishAssistant = (messages: readonly ChatMessage[]): readonly ChatMessage[] =>
  messages.map((message) =>
    message.role === "assistant" && message.streaming ? { ...message, streaming: false } : message,
  );

/** Text of an `AgentMessage.content` (string or text-block array). */
const contentText = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block) => {
      const record = asRecord(block);
      return record !== null && record.type === "text" ? (asString(record.text) ?? "") : "";
    })
    .join("");
};

/** Thinking text of an assistant `AgentMessage.content`. */
const contentThinking = (content: unknown): string => {
  if (!Array.isArray(content)) return "";
  return content
    .map((block) => {
      const record = asRecord(block);
      return record !== null && record.type === "thinking"
        ? (asString(record.thinking) ?? "")
        : "";
    })
    .join("");
};

const contentTools = (content: unknown): readonly ChatTool[] => {
  if (!Array.isArray(content)) return [];
  return content.flatMap((block): ChatTool[] => {
    const record = asRecord(block);
    if (record === null || record.type !== "toolCall") return [];
    const id = asString(record.id);
    const name = asString(record.name);
    if (id === null || name === null) return [];
    return [
      {
        id,
        name,
        args: record.arguments ?? null,
        status: "done" as const,
        partial: null,
        result: null,
        output: "",
      },
    ];
  });
};

/**
 * Hydrate a `get_messages` response (resumed session) into the chat model.
 * Tool results attach to the tool call they belong to.
 */
/** The context a stored user message carried, when the transcript records it. */
const readContext = (value: unknown): readonly ContextAttachment[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const out: ContextAttachment[] = [];
  for (const entry of value) {
    const item = asRecord(entry);
    const kind = item === null ? null : asString(item.kind);
    if (item === null || kind === null) continue;
    out.push({ id: `history-ctx-${out.length}`, item: item as unknown as ContextItem });
  }
  return out.length > 0 ? out : undefined;
};

export const hydrateMessages = (data: unknown): readonly ChatMessage[] => {
  const record = asRecord(data);
  const raw = record?.messages;
  if (!Array.isArray(raw)) return [];
  const messages: ChatMessage[] = [];
  for (const entry of raw) {
    const message = asRecord(entry);
    if (message === null) continue;
    const role = asString(message.role);
    const content = message.content;
    if (role === "user") {
      const text = contentText(content);
      if (text.length > 0) {
        messages.push({
          id: `history-${messages.length}`,
          role: "user",
          text,
          thinking: "",
          tools: [],
          streaming: false,
          context: readContext(message.context),
        });
      }
    } else if (role === "assistant") {
      messages.push({
        id: `history-${messages.length}`,
        role: "assistant",
        text: contentText(content),
        thinking: contentThinking(content),
        tools: contentTools(content),
        streaming: false,
        error: asString(message.errorMessage),
      });
    } else if (role === "toolResult") {
      const toolCallId = asString(message.toolCallId);
      const result = contentText(content);
      const isError = message.isError === true;
      if (toolCallId === null) continue;
      for (let at = messages.length - 1; at >= 0; at -= 1) {
        const candidate = messages[at];
        if (candidate === undefined || candidate.role !== "assistant") continue;
        const index = candidate.tools.findIndex((tool) => tool.id === toolCallId);
        if (index === -1) continue;
        messages[at] = {
          ...candidate,
          tools: candidate.tools.map((tool, toolIndex) =>
            toolIndex === index
              ? { ...tool, status: isError ? "error" : "done", result }
              : tool,
          ),
        };
        break;
      }
    }
  }
  return messages;
};

/* ------------------------------------------------------------------ */
/* Response reduction                                                  */
/* ------------------------------------------------------------------ */

type EngineResponse = Extract<EngineEvent, { event: "response" }>;

const reduceResponse = (state: ChatState, event: EngineResponse): ChatState => {
  const data = asRecord(event.data);
  const command = event.command;

  if (!event.success) {
    // A cancelled switch is not an error; everything else is shown.
    return { ...state, error: event.error ?? `${command ?? "engine"} failed` };
  }

  switch (command) {
    case "get_state": {
      if (data === null) return state;
      const model = readModel(data.model);
      return {
        ...state,
        model: model ?? state.model,
        thinkingLevel: asString(data.thinkingLevel) ?? state.thinkingLevel,
        session: {
          file: asString(data.sessionFile),
          id: asString(data.sessionId),
          name: asString(data.sessionName),
          messageCount: asNumber(data.messageCount),
        },
      };
    }
    case "get_available_models": {
      const models = Array.isArray(data?.models)
        ? (data.models.map(readModel).filter((m): m is ChatModel => m !== null))
        : [];
      return { ...state, models };
    }
    case "get_available_thinking_levels": {
      const levels = Array.isArray(data?.levels)
        ? data.levels.filter((level): level is string => typeof level === "string")
        : [];
      return { ...state, thinkingLevels: levels };
    }
    case "get_session_stats": {
      const stats = readSessionStats(event.data);
      return {
        ...state,
        usage: stats.usage ?? state.usage,
        contextWindow: stats.contextWindow ?? state.contextWindow,
      };
    }
    case "get_messages":
      return { ...state, messages: hydrateMessages(event.data) };
    case "set_model": {
      const model = readModel(event.data);
      return model === null ? state : { ...state, model };
    }
    case "set_thinking_level":
      return {
        ...state,
        thinkingLevel: asString(data?.level) ?? state.thinkingLevel,
      };
    case "prompt": {
      const disposition = asString(data?.disposition);
      if (disposition === "handled") {
        return { ...state, streaming: false, notice: "The session handled the prompt directly." };
      }
      return { ...state, streaming: true };
    }
    case "switch_session": {
      if (data?.cancelled === true) {
        return { ...state, notice: "The session switch was cancelled." };
      }
      return state;
    }
    default:
      return state;
  }
};

/* ------------------------------------------------------------------ */
/* Tool helpers                                                        */
/* ------------------------------------------------------------------ */

const blankTool = (id: string, name: string, args: unknown): ChatTool => ({
  id,
  name,
  args,
  status: "running",
  partial: null,
  result: null,
  output: "",
});

const updateTool = (
  messages: readonly ChatMessage[],
  toolCallId: string | null,
  update: (tool: ChatTool) => ChatTool,
): readonly ChatMessage[] => {
  if (toolCallId === null) return messages;
  for (let at = messages.length - 1; at >= 0; at -= 1) {
    const message = messages[at];
    if (message === undefined || message.role !== "assistant") continue;
    if (!message.tools.some((tool) => tool.id === toolCallId)) continue;
    return messages.map((candidate, index) =>
      index === at
        ? {
            ...candidate,
            tools: candidate.tools.map((tool) =>
              tool.id === toolCallId ? update(tool) : tool,
            ),
          }
        : candidate,
    );
  }
  return messages;
};

/** `message_update` is delta-only on the wire (docs/json.md). */
const reduceMessageUpdate = (
  state: ChatState,
  event: Extract<EngineEvent, { event: "message-update" }>,
): ChatState => {
  const delta = event.delta;
  if (delta === null || delta.length === 0) return state;
  if (event.event_type !== "text_delta" && event.event_type !== "thinking_delta") {
    return state;
  }
  const { messages, index } = ensureAssistant(state.messages);
  const key = event.event_type === "text_delta" ? "text" : "thinking";
  return {
    ...state,
    messages: updateAssistant(messages, index, (message) => ({
      ...message,
      streaming: true,
      [key]: message[key] + delta,
    })),
  };
};

/* ------------------------------------------------------------------ */
/* The reducer                                                         */
/* ------------------------------------------------------------------ */

export const reduceEngineEvent = (state: ChatState, event: EngineEvent): ChatState => {
  switch (event.event) {
    case "agent-start":
      return { ...state, streaming: true, error: null, notice: null };
    case "agent-settled": {
      const messages = finishAssistant(state.messages);
      const last = messages.at(-1);
      // A run that produced nothing is a fact of the session, not silence: the
      // owner must see that the engine finished without a reply (2026-11-17).
      // Thinking alone is not a reply: a model that ends a turn with reasoning
      // and no text leaves the owner staring at an empty bubble (2026-11-18).
      const replied =
        last !== undefined &&
        last.role === "assistant" &&
        (last.text.trim().length > 0 || last.tools.length > 0);
      return {
        ...state,
        streaming: false,
        messages: replied
          ? messages
          : [
              ...messages,
              {
                id: `assistant-${messages.length}`,
                role: "assistant",
                text: "",
                thinking: "",
                tools: [],
                streaming: false,
                error: "The engine finished without a reply — nothing came back for this prompt.",
              },
            ],
      };
    }
    case "message-update":
      return reduceMessageUpdate(state, event);
    case "message-end":
      return { ...state, messages: finishAssistant(state.messages) };
    case "thinking-level-changed":
      return { ...state, thinkingLevel: event.level ?? state.thinkingLevel };
    case "tool-start": {
      const toolCallId = event.tool_call_id;
      if (toolCallId === null) return state;
      const { messages, index } = ensureAssistant(state.messages);
      if (messages[index]?.tools.some((tool) => tool.id === toolCallId) === true) return state;
      return {
        ...state,
        messages: updateAssistant(messages, index, (message) => ({
          ...message,
          streaming: true,
          tools: [...message.tools, blankTool(toolCallId, event.tool_name, event.args)],
        })),
      };
    }
    case "tool-update":
      return {
        ...state,
        messages: updateTool(state.messages, event.tool_call_id, (tool) => ({
          ...tool,
          partial: event.partial,
        })),
      };
    case "tool-end":
      return {
        ...state,
        messages: updateTool(state.messages, event.tool_call_id, (tool) => ({
          ...tool,
          status: event.is_error ? "error" : "done",
          result: event.result,
        })),
      };
    case "bash-update":
      return {
        ...state,
        messages: updateTool(state.messages, event.id, (tool) => ({
          ...tool,
          output: tool.output + event.delta,
        })),
      };
    case "response":
      return reduceResponse(state, event);
    case "stderr":
      return { ...state, lastStderr: event.line };
    case "parse-error":
      return { ...state, error: event.error };
    case "extension-ui-request":
      return {
        ...state,
        notice: `The agent is waiting on an approval (${event.method}) that this build does not render yet.`,
      };
    case "exit":
      return {
        ...state,
        connected: false,
        streaming: false,
        messages: finishAssistant(state.messages),
        notice: "The engine session ended.",
      };
    default:
      return state;
  }
};

/** Fold a whole batch of events — the unit-tested `EngineEvent[] → state` shape. */
export const reduceEngineEvents = (
  state: ChatState,
  events: readonly EngineEvent[],
): ChatState => events.reduce(reduceEngineEvent, state);

export const reduceChatAction = (state: ChatState, action: ChatAction): ChatState => {
  switch (action.type) {
    case "event":
      return reduceEngineEvent(state, action.event);
    case "user":
      return {
        ...state,
        error: null,
        // Context is consumed by the message it was sent with, never carried
        // forward implicitly — re-attaching is an explicit act (the session log
        // in the widget offers it in one click).
        attachments: [],
        messages: [
          ...state.messages,
          {
            id: `user-${state.messages.length}`,
            role: "user",
            text: action.text,
            thinking: "",
            tools: [],
            streaming: false,
            context:
              state.attachments.length > 0 ? state.attachments : undefined,
          },
        ],
      };
    case "fallback-reply":
      return {
        ...state,
        messages: [
          ...state.messages,
          {
            id: `assistant-${state.messages.length}`,
            role: "assistant",
            text: action.text,
            thinking: "",
            tools: [],
            streaming: false,
          },
        ],
      };
    case "connected":
      return { ...state, connected: true, notice: null, error: null };
    case "notice":
      return { ...state, notice: action.notice };
    case "attach": {
      const key = contextItemKey(action.item);
      const exists = state.attachments.some(
        (attachment) => contextItemKey(attachment.item) === key,
      );
      if (exists) return state;
      return {
        ...state,
        attachments: [
          ...state.attachments,
          { id: `attach-${state.attachSeq}`, item: action.item },
        ],
        attachSeq: state.attachSeq + 1,
      };
    }
    case "setting": {
      const turn = state.messages.filter((message) => message.role === "user").length;
      const previous = [...state.settings]
        .reverse()
        .find((entry) => entry.key === action.key);
      // Re-selecting the current value is not an event.
      if (previous !== undefined && previous.value === action.value) return state;
      return {
        ...state,
        settings: [
          ...state.settings,
          {
            id: `setting-${state.settings.length}`,
            key: action.key,
            value: action.value,
            turn,
          },
        ],
      };
    }
    case "toggle-initial": {
      // The starting set is only negotiable before the first prompt: once the
      // context is orchestrated it is a fact of the session, not a setting.
      if (state.messages.length > 0) return state;
      const off = state.disabledInitial.includes(action.key);
      return {
        ...state,
        disabledInitial: off
          ? state.disabledInitial.filter((key) => key !== action.key)
          : [...state.disabledInitial, action.key],
      };
    }
    case "detach":
      return {
        ...state,
        attachments: state.attachments.filter((attachment) => attachment.id !== action.id),
      };
    case "announce":
      return {
        ...state,
        messages: [
          ...state.messages,
          {
            id: `assistant-${state.messages.length}`,
            role: "assistant",
            text: action.text,
            thinking: "",
            tools: [],
            streaming: false,
          },
        ],
      };
    case "open-session": {
      // Selecting a stored session: the transcript belongs to it, so the view
      // resets. The engine resume happens above this reducer (the hook).
      const session = state.sessions.find((entry) => entry.path === action.path);
      if (session === undefined) return state;
      return {
        ...state,
        messages: [],
        attachments: [],
        attachSeq: 0,
        disabledInitial: [],
        notice: null,
        error: null,
        session: { file: session.path, name: session.name ?? null },
      };
    }
    case "sessions":
      return { ...state, sessions: action.sessions };
    case "clear-conversation":
      return {
        ...state,
        streaming: false,
        messages: [],
        attachments: [],
        attachSeq: 0,
        settings: [],
        disabledInitial: [],
        usage: null,
        contextWindow: null,
        session: null,
        notice: null,
        error: null,
        lastStderr: null,
      };
    case "reset":
      return initialChatState;
  }
};

/** A short display label for a model option. */
export const modelLabel = (model: ChatModel): string =>
  model.name !== undefined && model.name !== null && model.name.length > 0
    ? model.name
    : `${model.provider}/${model.id}`;

/** One option the model picker renders. */
export interface ModelPickerOption {
  readonly value: string;
  readonly label: string;
  /** Part of the configured shortlist (the product's offer). */
  readonly preferred: boolean;
}

export interface ModelPickerList {
  readonly options: readonly ModelPickerOption[];
  /** Pool entries the "show all" toggle would reveal. */
  readonly hidden: number;
}

/**
 * The chat's model list: the configured shortlist first, in the owner's order,
 * then — only when `showAll` — the rest of the discovered pool. The current
 * model is always present, even when it left the configuration: it stays
 * selectable (marked stale by its absence from the shortlist) until the user
 * switches, per `docs/model-selection.md` §4.
 *
 * Pure and host-driven: the widget renders this, it never decides enablement.
 */
export const modelPickerOptions = (
  models: readonly ChatModel[],
  preferred: readonly string[],
  currentId: string | null,
  showAll: boolean,
): ModelPickerList => {
  const byId = new Map(models.map((model) => [model.id, model]));
  const options: ModelPickerOption[] = [];
  const seen = new Set<string>();
  for (const id of preferred) {
    const model = byId.get(id);
    if (model === undefined || seen.has(id)) continue;
    seen.add(id);
    options.push({ value: model.id, label: modelLabel(model), preferred: true });
  }
  if (currentId !== null && !seen.has(currentId)) {
    const current = byId.get(currentId);
    seen.add(currentId);
    options.push({
      value: currentId,
      label: current === undefined ? currentId : modelLabel(current),
      preferred: false,
    });
  }
  const rest = models.filter((model) => !seen.has(model.id));
  if (showAll) {
    for (const model of rest) {
      options.push({ value: model.id, label: modelLabel(model), preferred: false });
    }
  }
  return { options, hidden: showAll ? 0 : rest.length };
};

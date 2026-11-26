// The chat widget — the product's primary surface (S31/S32).
//
// Conversation: user and assistant messages, collapsible thinking, tool calls,
// **Context is per message** — the chips a
// prompt carries render on that turn, and the composer below the transcript
// shows only what the *next* message will carry. There is no implicit workspace
// context in the global chat.
//
// Below the transcript, in order: the session context log (everything already
// sent, collapsible, one click to reuse), the pending attachment list with its
// add form, then the composer and the drop-note action.
//
// Presentational by rule: everything arrives through `chat` (the engine hook)
// and `onDrop`; this file imports no transport, no `invoke` and no `fetch`.

import { useEffect, useMemo, useRef, useState } from "react";

import type { ChatModels, ContextItem } from "../client";
import {
  parseCapabilityAnswer,
  type CapabilityBlock,
  type CapabilityRequest,
} from "../engine/capability";
import type { ChatMessage, ChatTool, ContextAttachment } from "../engine/chat-state";
import { modelPickerOptions } from "../engine/chat-state";
import { contextItemKey, contextItemLabel } from "../engine/context";
import type { EngineChat } from "../engine/useEngineSession";
import { Icon } from "../shell/icons";
import { Select } from "../shell/Select";
import { ChatContextPanel } from "./ChatContextPanel";
import { PathText } from "./PathText";
import { formatTranscript } from "../engine/transcript";
import { citationAttributes } from "./citation";

/** What the host did with one capability call, as the turn renders it. */
export interface CapabilityOutcome {
  readonly status: "done" | "failed";
  /** Why it failed — the host's reason, shown in place and never invented here. */
  readonly reason?: string | null;
}

/** A grant's state as the ledger shows it (active ones are not listed). */
export type GrantState = "spent" | "expired";

export interface ChatWidgetProps {
  readonly chat: EngineChat;
  /**
   * The configured chat shortlist (`config.models`). The host passes it in;
   * the widget only renders the order — it holds no provider or enablement
   * knowledge. Absent means "show the pool as discovered".
   */
  readonly models?: ChatModels;
  /** Open the shell's Models settings (the host owns the surface). */
  readonly onConfigureModels?: () => void;
  /**
   * Whether a path/URL can be attached here. The host knows what the environment
   * can resolve: a browser has no filesystem paths, so the PWA offer page hides
   * the field rather than offering something that cannot work. Default `true`.
   */
  readonly canAttachContext?: boolean;
  /**
   * Whether the host can read documents. A browser page cannot open a file by
   * path, so the ledger shows labels without an open affordance rather than
   * offering an action that fails (owner, 2026-11-18).
   */
  readonly canOpenDocuments?: boolean;
  /**
   * Whether the session bar shows the model and thinking selectors. A host that
   * fixes the engine (the browser showcase runs one model) hides them; the
   * accounting and `Stop` stay. Default `true`.
   */
  readonly showModelControls?: boolean;
  /**
   * What the session bar reports: `full` (tokens and cost, then the context
   * window), `context` (the window only — right for a local or in-browser
   * engine, where tokens and cost say nothing), or `none`. Default `full`.
   */
  readonly sessionStats?: "full" | "context" | "none";
  /**
   * Whether the panel prints notices and error lines. Off, the transcript is
   * only the conversation — the host is responsible for telling the owner
   * another way. Default `true`.
   */
  readonly showDiagnostics?: boolean;
  /** Rename the session in place; the host owns where the name lives. */
  readonly onRenameSession?: (name: string) => void;
  /**
   * Summarise another conversation into this one. The host reads that session
   * and tasks the model with it; without the prop the panel only records a
   * subject, which is all a host without session access can do.
   */
  readonly onSummariseSession?: (path: string, name: string) => void;
  /**
   * Open a temporal research session instead of drafting a research item. The
   * host owns that session; the panel only reports the subject.
   */
  readonly onStartResearch?: (subject: string) => void;
  /**
   * A capability call the answer asked for. The widget parses the block, strips
   * it from the visible text and reports the intent — it never executes one,
   * and it never learns a node, a selector or a slot's contents.
   */
  readonly onCapabilityCall?: (call: CapabilityRequest) => void;
  /**
   * Outcomes by call id. The host owns the journal; a call with no entry yet is
   * rendered as pending, so the row never claims an outcome it was not given.
   */
  readonly capabilityResults?: Readonly<Record<string, CapabilityOutcome>>;
  /**
   * Context rows whose grant is no longer usable, keyed by context item key.
   * The row stays in the ledger, greyed — a spent mandate is history, not noise.
   */
  readonly grantStates?: Readonly<Record<string, GrantState>>;
}

/**
 * One capability call in the turn: the answer's action, in place of the block
 * it was written as. The status word is kept for screen readers — the tick is
 * decoration, never the only carrier.
 */
const CapabilityRow = ({
  block,
  outcome,
}: {
  readonly block: CapabilityBlock;
  readonly outcome?: CapabilityOutcome;
}) => {
  const status = block.error !== null ? "failed" : (outcome?.status ?? "pending");
  const reason = block.error ?? outcome?.reason ?? null;
  const slot = typeof block.args.slot === "string" ? block.args.slot : null;
  return (
    <li className={`chat-capability is-${status}`}>
      <span className="chat-capability-mark" aria-hidden="true">
        {status === "done" ? "✓" : status === "failed" ? "✗" : "…"}
      </span>
      <span className="chat-capability-call mono">{block.call ?? "capability"}</span>
      {slot === null ? null : (
        <span className="chat-capability-slot mono">→ {slot}</span>
      )}
      {reason === null ? null : <span className="chat-capability-reason">{reason}</span>}
      <span className="sr-only">
        {status === "done" ? "done" : status === "failed" ? "failed" : "running"}
      </span>
    </li>
  );
};

const formatTokens = (tokens: number): string =>
  tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : `${tokens}`;

/** A rough local estimate — the core's authoritative count arrives with usage. */
const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

const shortJson = (value: unknown): string => {
  if (value === null || value === undefined) return "";
  try {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    return text.length > 160 ? `${text.slice(0, 157)}…` : text;
  } catch {
    return String(value);
  }
};

/** The last few lines of a stream, so a long run stays a row, not a scroll box. */
const tailLines = (text: string, keep = 3): { text: string; truncated: boolean } => {
  const lines = text.replace(/\r\n/g, "\n").split("\n").filter((line) => line.length > 0);
  if (lines.length <= keep) return { text: lines.join("\n"), truncated: false };
  return { text: lines.slice(-keep).join("\n"), truncated: true };
};

/**
 * One tool call as a ledger row: name, the arguments it was given, the result.
 * Status is the row's surface — green for a completed call, red for a failed
 * one — with the word itself kept for screen readers (state never depends on
 * colour alone). Output is the tail only: three lines, no scrollbar.
 */
const ToolRow = ({
  tool,
  onOpenPath,
}: {
  readonly tool: ChatTool;
  readonly onOpenPath: (path: string) => void;
}) => {
  const args = shortJson(tool.args);
  const output = tailLines(tool.output);
  const status = tool.status === "running" ? "running" : tool.status === "error" ? "failed" : "done";
  return (
    <li className={`chat-tool chat-tool-${tool.status} is-flat`}>
      <div className="chat-tool-line">
        <span className="chat-tool-name mono">{tool.name}</span>
        {args.length > 0 ? (
          <code className="chat-tool-args mono">
            <PathText text={args} onOpen={onOpenPath} />
          </code>
        ) : null}
        <span className="sr-only">{status}</span>
      </div>
      {output.text.length > 0 ? (
        <pre className="chat-tool-output mono">
          {output.truncated ? <span className="chat-tool-cut">…</span> : null}
          <PathText text={output.text} onOpen={onOpenPath} />
        </pre>
      ) : null}
      {tool.result !== null && tool.result !== undefined ? (
        <p className="chat-tool-result">
          <strong>result</strong>{" "}
          <span className="mono chat-tool-result-value">
            <PathText text={shortJson(tool.result)} onOpen={onOpenPath} />
          </span>
        </p>
      ) : null}
    </li>
  );
};

/** Tools that can change something on disk — the only turns worth reverting. */
const REVERTIBLE = /^(write|edit|apply|patch|create|delete|rename|move|bash)/i;

const revertsSomething = (message: ChatMessage): boolean =>
  message.tools.some((tool) => REVERTIBLE.test(tool.name) && tool.status === "done");

interface MessageActions {
  readonly copied: boolean;
  readonly onCopy: () => void;
  readonly editing: boolean;
  readonly draft: string;
  readonly revertPending: boolean;
  readonly onEditStart: () => void;
  readonly onEditCancel: () => void;
  readonly onEditChange: (text: string) => void;
  readonly onEditSubmit: () => void;
  /** Revertible turns that would have to be undone to fork here. */
  readonly forkImpact: number;
  readonly onRevertAsk: () => void;
  readonly onRevertCancel: () => void;
  readonly onRevertConfirm: () => void;
}

const Message = ({
  message,
  turn,
  actions,
  showDiagnostics,
  onOpenItem,
  onOpenPath,
  canOpenDocuments,
  metaHidden,
  onToggleMeta,
  capabilityResults,
}: {
  readonly message: ChatMessage;
  readonly turn: number | null;
  readonly actions: MessageActions;
  readonly showDiagnostics: boolean;
  readonly onOpenItem: (item: ContextItem) => void;
  readonly onOpenPath: (path: string) => void;
  readonly canOpenDocuments: boolean;
  readonly capabilityResults?: Readonly<Record<string, CapabilityOutcome>>;
  /** Meta (internal lanes + tool calls) hidden — the answer stands alone. */
  readonly metaHidden: boolean;
  readonly onToggleMeta: () => void;
}) => {
  const context = message.context ?? [];
  const canRevert =
    message.role === "assistant" && !message.streaming && revertsSomething(message);
  // The internal work of a turn: the model's private lane, or several labelled
  // lanes when the analysis was fanned out. `thinking` is the single-lane case.
  const lanes =
    message.threads ??
    (message.thinking.length > 0
      ? [{ id: "thinking", label: "thinking", text: message.thinking }]
      : []);
  const hasMeta = lanes.length > 0 || message.tools.length > 0;
  const showMeta = hasMeta && !metaHidden;
  // The answer is what the owner reads; the blocks a model wrote are actions,
  // rendered as rows below it (never as JSON in the prose).
  const parsed = useMemo(() => parseCapabilityAnswer(message.text), [message.text]);
  return (
    <article
      className={`bubble bubble-${message.role === "user" ? "user" : "ai"}${
        metaHidden ? " is-answer-only" : ""
      }`}
      // Only the prompt owns the anchor: an assistant turn shares its number.
      id={turn !== null && message.role === "user" ? `chat-turn-${turn}` : undefined}
      data-turn={turn !== null && message.role === "user" ? turn : undefined}
    >
      <div className="msg-head">
        <span className="msg-role">
          {message.role === "user" ? "owner" : "assistant"}
        </span>
        {hasMeta ? (
          <button
            type="button"
            className="msg-meta-toggle"
            title={
              metaHidden
                ? "Show the thinking, tool calls and internal lanes"
                : "Show the answer only — hide the thinking and tool calls"
            }
            onClick={onToggleMeta}
          >
            <Icon name="activity" size={10} />
            <span>{metaHidden ? "show work" : "answer only"}</span>
          </button>
        ) : null}
      </div>

      {context.length > 0 ? (
        <ul className="bubble-context" aria-label="Context sent with this message">
          {context.map((attachment) => {
            const label = contextItemLabel(attachment.item);
            const openable =
              attachment.item.kind === "file" || attachment.item.kind === "range";
            return (
              <li key={attachment.id}>
                <button
                  type="button"
                  className="bubble-context-chip"
                  title={openable ? `Preview ${label}` : label}
                  onClick={() => onOpenItem(attachment.item)}
                  disabled={!canOpenDocuments || !openable}
                >
                  {/* chat and research labels already carry their source. */}
                  {attachment.item.kind === "chat" || attachment.item.kind === "research" ? null : (
                    <span className="chat-context-kind">{attachment.item.kind}</span>
                  )}
                  <span className="bubble-context-label mono">{label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {actions.editing ? (
        <div className="msg-edit">
          <textarea
            className="msg-edit-input"
            aria-label="Edit the message"
            value={actions.draft}
            onChange={(event) => actions.onEditChange(event.target.value)}
            rows={Math.min(6, Math.max(2, actions.draft.split("\n").length))}
          />
          {/* Forking is not time travel: the branch continues from here, and
              anything already written after this point has to be dealt with. */}
          <ul className="msg-edit-impact" aria-label="What forking does">
            <li>
              <span className="msg-edit-key">generic chat</span>
              forks as a branch — nothing on disk changes
            </li>
            <li className={actions.forkImpact > 0 ? "is-active" : undefined}>
              <span className="msg-edit-key">workspace chat</span>
              {actions.forkImpact > 0
                ? `auto-reverts ${actions.forkImpact} change${
                    actions.forkImpact === 1 ? "" : "s"
                  } made after this turn, recorded as journal entries`
                : "nothing was written after this turn — a clean fork"}
            </li>
          </ul>
          <div className="msg-edit-actions">
            <button type="button" className="btn ghost" onClick={actions.onEditCancel}>
              Cancel
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={actions.draft.trim().length === 0}
              onClick={actions.onEditSubmit}
            >
              Fork from here
            </button>
          </div>
        </div>
      ) : parsed.visible.length > 0 ? (
        <p className="bubble-text">
          <PathText text={parsed.visible} onOpen={onOpenPath} />
        </p>
      ) : null}

      {parsed.blocks.length > 0 ? (
        <ul className="chat-capabilities" aria-label="Capability calls">
          {parsed.blocks.map((block) => (
            <CapabilityRow
              key={`${message.id}:${block.index}`}
              block={block}
              outcome={capabilityResults?.[`${message.id}:${block.index}`]}
            />
          ))}
        </ul>
      ) : null}

      {/* The work behind the answer: thinking/lanes first, then what ran. One
          block, one toggle — the answer above it is the thing being read. */}
      {showMeta ? (
        <div className="msg-meta">
          {lanes.length > 0 ? (
            <details className="chat-internal">
              <summary>
                <span className="chat-internal-label">internal</span>
                <span className="chat-internal-count">
                  {lanes.length === 1 ? "1 lane" : `${lanes.length} lanes`}
                </span>
              </summary>
              <div className="chat-internal-body">
                {lanes.map((lane) => (
                  <details key={lane.id} className="chat-lane">
                    <summary>{lane.label}</summary>
                    <pre>{lane.text}</pre>
                  </details>
                ))}
              </div>
            </details>
          ) : null}
          {message.tools.length > 0 ? (
            <ul className="chat-tools" aria-label="Tool calls">
              {message.tools.map((tool) => (
                <ToolRow key={tool.id} tool={tool} onOpenPath={onOpenPath} />
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {actions.revertPending ? (
        <div className="msg-revert" role="group" aria-label="Confirm undo request">
          <p>
            This asks the agent to undo the turn as a <strong>new task</strong>. It is{" "}
            <strong>not a revert</strong> of the applied change set — the workspace only changes
            through the change-set approve → apply path.
          </p>
          <div className="msg-revert-actions">
            <button type="button" className="btn ghost" onClick={actions.onRevertCancel}>
              Cancel
            </button>
            <button type="button" className="btn secondary" onClick={actions.onRevertConfirm}>
              Ask the agent to undo
            </button>
          </div>
        </div>
      ) : null}

      {!actions.editing ? (
        <div className="msg-actions">
          {message.role === "user" ? (
            <button
              type="button"
              className="msg-action"
              title="Edit this prompt and fork the session from here"
              onClick={actions.onEditStart}
            >
              Edit
            </button>
          ) : null}
          {canRevert ? (
            <button
              type="button"
              className="msg-action"
              title="Ask the agent to undo this turn — a new task, not a revert of a change set"
              onClick={actions.onRevertAsk}
            >
              Ask to undo
            </button>
          ) : null}
          <button
            type="button"
            className="msg-action"
            title="Copy this message to the clipboard"
            onClick={actions.onCopy}
          >
            {actions.copied ? "copied" : "Copy"}
          </button>
        </div>
      ) : null}
      {showDiagnostics &&
      message.error !== undefined &&
      message.error !== null &&
      message.error.length > 0 ? (
        <p className="chat-error" role="alert">
          {message.error}
        </p>
      ) : null}
    </article>
  );
};

interface DocumentView {
  readonly path: string;
  readonly text: string;
}

interface LineSelection {
  readonly start: number;
  readonly end: number;
}

export const ChatWidget = ({
  chat,
  models,
  onConfigureModels,
  canAttachContext = true,
  canOpenDocuments = true,
  showModelControls = true,
  sessionStats = "full",
  showDiagnostics = true,
  onRenameSession,
  onSummariseSession,
  onStartResearch,
  onCapabilityCall,
  capabilityResults,
  grantStates,
}: ChatWidgetProps) => {
  const [draft, setDraft] = useState("");
  // Renaming happens in the title row, against whatever store the host owns.
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [attachPath, setAttachPath] = useState("");
  // Editing a prompt forks the session; reverting is a new turn. Both are
  // journalled actions, never time travel.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [revertId, setRevertId] = useState<string | null>(null);
  // Per-turn: the work (thinking, lanes, tool calls) is hidden by default and
  // each turn can reveal its own — a turn reads as its answer (owner, 2026-11-17).
  const [metaShown, setMetaShown] = useState<Readonly<Record<string, boolean>>>({});
  // Which message was just copied, so the button can say so for a moment.
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [chatCopied, setChatCopied] = useState(false);
  const [document, setDocument] = useState<DocumentView | null>(null);
  const [documentError, setDocumentError] = useState<string | null>(null);
  const [selection, setSelection] = useState<LineSelection | null>(null);
  // The pool is what the engine advertises; the shortlist is the offer. The
  // rest of the pool sits behind this toggle (decision: `docs/model-selection.md`).
  const [showAllModels, setShowAllModels] = useState(false);

  const { state } = chat;
  const attachments = state.attachments;
  // One intent per finished block: the widget reports the call it read and
  // stops there. The host validates it, performs it and writes the journal the
  // row above renders — the widget never learns how it went by itself.
  const dispatched = useRef(new Set<string>());
  useEffect(() => {
    if (onCapabilityCall === undefined) return;
    for (const message of state.messages) {
      if (message.role !== "assistant" || message.streaming) continue;
      const parsed = parseCapabilityAnswer(message.text);
      parsed.blocks.forEach((block) => {
        const id = `${message.id}:${block.index}`;
        if (dispatched.current.has(id)) return;
        dispatched.current.add(id);
        // A block that did not parse is a rendering fact, not an intent.
        if (block.call === null || block.error !== null) return;
        onCapabilityCall({ id, call: block.call, args: block.args });
      });
    }
  }, [state.messages, onCapabilityCall]);
  // Ids are derived from the message list, so a cleared session also clears the
  // record of what was already reported.
  useEffect(() => {
    if (state.messages.length === 0) dispatched.current.clear();
  }, [state.messages.length]);
  // Every distinct context already sent in this session — the transcript is the
  // source of truth, so re-attaching is a choice, never a guess.
  const sessionContext = useMemo(() => {
    const seen = new Set<string>();
    const out: ContextAttachment[] = [];
    for (const message of state.messages) {
      for (const attachment of message.context ?? []) {
        const key = contextItemKey(attachment.item);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(attachment);
      }
    }
    return out;
  }, [state.messages]);
  // The initial set is the global block, shown as one chip. It is only
  // negotiable before the first prompt; after that the session has it.
  const globalItem: ContextItem | null =
    chat.globalContext?.enabled === true
      ? { kind: "file", path: chat.globalContext.path }
      : null;
  const globalKey = globalItem === null ? null : contextItemKey(globalItem);
  const globalOff = globalKey !== null && state.disabledInitial.includes(globalKey);
  // Committed chips are the session's map; a chip that is draft again (attach,
  // or switched back on) is shown once, in its fresh colour.
  const draftKeys = new Set(attachments.map((attachment) => contextItemKey(attachment.item)));
  const committed = sessionContext.filter(
    (attachment) => !draftKeys.has(contextItemKey(attachment.item)),
  );
  // Which user turn first carried each item — the ledger's `TURN n` gutter.
  const conversationRef = useRef<HTMLDivElement>(null);
  // Follow the conversation while it grows; stop following when the owner
  // scrolls up to read, resume when they come back to the bottom.
  const stickToBottom = useRef(true);
  // Message id → the user turn it belongs to (its prompt, or the prompt it
  // answers), so a ledger row and a revert both name the right turn.
  const turns = useMemo(() => {
    const map = new Map<string, number>();
    let turn = 0;
    for (const message of state.messages) {
      if (message.role === "user") turn += 1;
      map.set(message.id, turn);
    }
    return map;
  }, [state.messages]);
  const sentTurn = useMemo(() => {
    const map = new Map<string, number>();
    let turn = 0;
    for (const message of state.messages) {
      if (message.role !== "user") continue;
      turn += 1;
      for (const attachment of message.context ?? []) {
        const key = contextItemKey(attachment.item);
        if (!map.has(key)) map.set(key, turn);
      }
    }
    return map;
  }, [state.messages]);
  const lines = useMemo(() => (document === null ? [] : document.text.split("\n")), [document]);

  useEffect(() => {
    const element = conversationRef.current;
    if (element === null) return;
    // Sending always brings the thread to the end — scrolling up to read, or
    // jumping to a context row, must not strand the new prompt off-screen.
    const last = state.messages.at(-1);
    const sentNow = last !== undefined && last.role === "user";
    if (!sentNow && !stickToBottom.current) return;
    stickToBottom.current = true;
    // `auto`, not a bare assignment: this also cancels any scroll still in
    // flight from a previous interaction. jsdom has no `scrollTo`.
    if (typeof element.scrollTo === "function") {
      element.scrollTo({ top: element.scrollHeight, behavior: "auto" });
    } else {
      element.scrollTop = element.scrollHeight;
    }
  }, [state.messages, state.streaming]);

  const startEdit = (message: ChatMessage): void => {
    setEditingId(message.id);
    setEditDraft(message.text);
    setRevertId(null);
  };

  /**
   * Fork point. The core has no replay path yet, so the widget says so instead
   * of silently appending the prompt at the end of the branch, which would be
   * a different, wrong action.
   */
  const submitEdit = (turn: number | null): void => {
    const text = editDraft.trim();
    if (text.length === 0) return;
    const impact = revertsAfter(turn);
    chat.notify?.(
      `Fork from ${turn === null ? "this turn" : `turn ${turn}`} needs the core's replay path — ` +
        `the edited prompt is kept here and nothing was sent. ` +
        (impact === 0
          ? "Nothing would need reverting."
          : `${impact} later turn${impact === 1 ? "" : "s"} would need an auto-revert first.`),
    );
  };

  /**
   * Not a revert: this sends a new task asking the agent to undo. A real revert
   * is an inverse change set through the approval path (`docs/chat-widget-api.md`).
   */
  const confirmRevert = (message: ChatMessage, turn: number | null): void => {
    setRevertId(null);
    const touched = message.tools
      .filter((tool) => REVERTIBLE.test(tool.name))
      .map((tool) => tool.name)
      .join(", ");
    chat.send(
      `Undo the changes from ${turn === null ? "the previous turn" : `turn ${turn}`}` +
        `${touched.length > 0 ? ` (${touched})` : ""}. ` +
        "Treat it as a new task: apply the inverse change and report what you touched.",
    );
  };

  /** Turns after `turn` that changed something and would need undoing. */
  const revertsAfter = (turn: number | null): number => {
    if (turn === null) return 0;
    let seen = 0;
    let count = 0;
    for (const message of state.messages) {
      if (message.role === "user") {
        seen += 1;
        continue;
      }
      // Forking at turn n discards that turn's reply too.
      if (seen >= turn && revertsSomething(message)) count += 1;
    }
    return count;
  };

  const copy = (text: string, id: string | null): void => {
    void navigator.clipboard?.writeText(text).catch(() => undefined);
    if (id === null) {
      setChatCopied(true);
      window.setTimeout(() => setChatCopied(false), 1500);
      return;
    }
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((current) => (current === id ? null : current)), 1500);
  };

  const actionsFor = (message: ChatMessage, turn: number | null): MessageActions => ({
    copied: copiedId === message.id,
    onCopy: () => copy(message.text, message.id),
    editing: editingId === message.id,
    draft: editDraft,
    revertPending: revertId === message.id,
    onEditStart: () => startEdit(message),
    onEditCancel: () => setEditingId(null),
    onEditChange: setEditDraft,
    onEditSubmit: () => submitEdit(turn),
    forkImpact: revertsAfter(turn),
    onRevertAsk: () => setRevertId(message.id),
    onRevertCancel: () => setRevertId(null),
    onRevertConfirm: () => confirmRevert(message, turn),
  });

  /** The panel and the thread are views of one session: a row jumps to its turn. */
  const jumpToTurn = (turn: number): void => {
    const target = conversationRef.current?.querySelector(`[data-turn="${turn}"]`);
    if (target === null || target === undefined) return;
    // Instant, not smooth: a smooth scroll keeps animating after the jump and
    // then fights the scroll-to-end that a new prompt triggers (owner,
    // 2026-11-18). The flash marks the target instead.
    stickToBottom.current = false;
    if (typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ block: "center", behavior: "auto" });
    }
    target.classList.add("is-flash");
    window.setTimeout(() => target.classList.remove("is-flash"), 1000);
  };

  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    const prompt = draft.trim();
    if (prompt.length === 0) return;
    setDraft("");
    chat.send(prompt);
  };

  /**
   * Enter sends; `Shift`/`Ctrl`/`Cmd` + Enter is a line break (owner,
   * 2026-11-18). The modifier path falls through to the textarea's own
   * behaviour, so a soft newline stays a normal edit — undoable, no re-render.
   */
  const onComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== "Enter") return;
    // An IME candidate window owns Enter while composing.
    if (event.nativeEvent.isComposing) return;
    if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    const prompt = draft.trim();
    if (prompt.length === 0) return;
    setDraft("");
    chat.send(prompt);
  };

  /**
   * One field, one decision: a path or a URL. The scheme is not the user's
   * problem — `file`, `dir`, `ssh://`, `https://` all enter the same way and the
   * core decides how to read them. A trailing slash means a directory.
   */
  const addFromForm = (event: React.FormEvent): void => {
    event.preventDefault();
    const path = attachPath.trim();
    if (path.length === 0) return;
    chat.attach({ kind: path.endsWith("/") ? "dir" : "file", path });
    setAttachPath("");
  };

  const openDocument = async (path: string): Promise<void> => {
    const target = path.trim();
    if (target.length === 0) return;
    setDocumentError(null);
    const result = await chat.readDocument(target);
    if (result.ok) {
      setDocument({ path: target, text: result.value });
      setSelection(null);
    } else {
      setDocument(null);
      setDocumentError(result.error.message);
    }
  };

  const selectLine = (line: number, extend: boolean): void => {
    setSelection((current) => {
      if (!extend || current === null) return { start: line, end: line };
      return line < current.start
        ? { start: line, end: current.start }
        : { start: current.start, end: line };
    });
  };

  const addSelection = (): void => {
    if (document === null || selection === null) return;
    chat.attach({
      kind: "range",
      path: document.path,
      start: selection.start,
      end: selection.end,
    });
    setDocument(null);
    setSelection(null);
  };

  const addWholeDocument = (): void => {
    if (document === null) return;
    chat.attach({ kind: "file", path: document.path });
    setDocument(null);
    setSelection(null);
  };

  // The shortlist first, in the owner's order; the rest of the pool behind the
  // toggle. A model that left the configuration stays selectable while the
  // session still uses it (decision §4.3).
  const preferredIds = models?.shortlist.map((entry) => entry.id) ?? [];
  // No configured shortlist means no configured offer yet: show the pool, which
  // is the old behaviour, instead of hiding everything but the current model.
  const fullPool = showAllModels || preferredIds.length === 0;
  const picker = modelPickerOptions(
    state.models,
    preferredIds,
    state.model?.id ?? null,
    fullPool,
  );

  const openItem = (item: ContextItem): void => {
    if ((item.kind === "file" || item.kind === "range") && item.path !== undefined) {
      void openDocument(item.path);
    }
  };

  return (
    <section className="widget chat-widget" aria-label="Chat">
      {/* Title row: the widget's name on the left, the session history on the
          right. Switching opens that session — it never mixes two. */}
      <header className="chat-title-bar">
        <h2>Chat</h2>
        <Select
          label="Chat session"
          className="select-session"
          value={state.session?.file ?? ""}
          placeholder="Untitled chat"
          options={state.sessions.map((session) => ({
            value: session.path,
            label:
              session.name ??
              (session.path.split("/").filter(Boolean).at(-1) ?? session.path),
          }))}
          onChange={(path) => chat.switchSession(path)}
          disabled={state.sessions.length === 0}
        />
        <div className="chat-title-actions">
        {onRenameSession === undefined ? null : renaming ? (
          <input
            className="chat-rename"
            aria-label="Rename this chat"
            autoFocus
            value={renameDraft}
            onChange={(event) => setRenameDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                onRenameSession(renameDraft.trim());
                setRenaming(false);
              }
              if (event.key === "Escape") setRenaming(false);
            }}
            onBlur={() => setRenaming(false)}
          />
        ) : (
          <button
            type="button"
            className="btn secondary chat-title-action"
            title="Rename this chat"
            onClick={() => {
              setRenameDraft(state.session?.name ?? "");
              setRenaming(true);
            }}
          >
            ✎
          </button>
        )}
        <button
          type="button"
          className="btn secondary chat-title-action"
          title="Start a new conversation in the same engine session"
          onClick={() => chat.newChat()}
        >
          <Icon name="plus" size={12} /> <span>New chat</span>
        </button>
        <button
          type="button"
          className="btn secondary chat-title-action"
          title="Copy the whole conversation as text — context, prompts, answers and what ran"
          disabled={state.messages.length === 0}
          onClick={() => copy(formatTranscript(state), null)}
        >
          <Icon name="files" size={12} /> <span>{chatCopied ? "Copied" : "Copy chat"}</span>
        </button>
        </div>
      </header>

      {showDiagnostics && state.notice !== null ? (
        <p className="chat-notice" role="status">
          {state.notice}
        </p>
      ) : null}
      {showDiagnostics && state.error !== null ? (
        <p className="chat-error chat-error-session" role="alert">
          {state.error}
        </p>
      ) : null}

      <div className="chat-thread">
      <div
        className="conversation"
        aria-label="Conversation"
        ref={conversationRef}
        onScroll={(event) => {
          const element = event.currentTarget;
          const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
          stickToBottom.current = distance < 80;
        }}
      >
        {state.messages.length === 0 ? (
          <p className="state empty">
            Ask the agent anything. Add a path or URL below to give it context.
          </p>
        ) : (
          state.messages.map((message) => (
            <Message
              key={message.id}
              message={message}
              turn={turns.get(message.id) ?? null}
              actions={actionsFor(message, turns.get(message.id) ?? null)}
              showDiagnostics={showDiagnostics}
              metaHidden={metaShown[message.id] !== true}
              onToggleMeta={() =>
                setMetaShown((current) => ({
                  ...current,
                  [message.id]: current[message.id] !== true,
                }))
              }
              onOpenItem={openItem}
          canOpenDocuments={canOpenDocuments}
              onOpenPath={(path) => void openDocument(path)}
              capabilityResults={capabilityResults}
            />
          ))
        )}
        {state.streaming ? (
          <p className="chat-streaming" role="status">
            <span className="dot" aria-hidden="true" /> Working…
          </p>
        ) : null}
      </div>

      {/* One place for the session's engine choices: the model and thinking
          selectors sit here, next to the accounting they explain, instead of
          being repeated in the header and the footer. */}
      <div className="chat-session-bar" aria-label="Session controls and accounting">
        {showModelControls ? (
        <div className="chat-selectors">
          <Select
            label="Model"
            searchable
            value={state.model?.id ?? ""}
            placeholder="Model…"
            options={picker.options.map((option) => ({
              value: option.value,
              label: option.label,
            }))}
            onChange={(id) => {
              const model =
                state.models.find((candidate) => candidate.id === id) ??
                (state.model?.id === id ? state.model : undefined);
              if (model !== undefined) chat.setModel(model);
            }}
          />
          {preferredIds.length > 0 && (picker.hidden > 0 || showAllModels) ? (
            <button
              type="button"
              className="btn secondary chat-show-all"
              aria-pressed={showAllModels}
              title="Show every model the engine advertises, not just the shortlist"
              onClick={() => setShowAllModels((current) => !current)}
            >
              {showAllModels ? "Shortlist only" : `All models (${picker.hidden})`}
            </button>
          ) : null}
          {onConfigureModels === undefined ? null : (
            <button
              type="button"
              className="btn secondary chat-configure-models"
              title="Providers, the chat shortlist, effort and purposes"
              onClick={onConfigureModels}
            >
              Configure models…
            </button>
          )}
          {state.thinkingLevels.length > 0 ? (
            <Select
              label="Thinking level"
              value={state.thinkingLevel ?? ""}
              placeholder="Thinking…"
              options={state.thinkingLevels.map((level) => ({ value: level, label: level }))}
              onChange={(level) => chat.setThinking(level)}
            />
          ) : null}
        </div>
        ) : null}
        {/* Everything after the selectors is one group: when the strip is narrow
            it moves to its own line instead of squeezing the controls. */}
        <div className="chat-session-tail">
          {sessionStats === "full" && state.usage !== null ? (
            <span className="chat-session-stat">
              {formatTokens(state.usage.total_tokens)} tokens · ${state.usage.cost_total.toFixed(4)}
            </span>
          ) : null}
          {sessionStats !== "none" && state.contextWindow !== null ? (
            <span className="chat-session-stat">
              {state.contextWindow.percent}% of {formatTokens(state.contextWindow.contextWindow)}
            </span>
          ) : null}
          <button
            type="button"
            className="btn secondary chat-stop"
            onClick={chat.stop}
            disabled={!state.connected && !state.streaming}
          >
            Stop
          </button>
        </div>
      </div>
      </div>

      <div className="chat-controls">
        {documentError !== null ? (
          <p className="chat-error doc-viewer-error" role="alert">
            Could not open the document: {documentError}
          </p>
        ) : null}

        <ChatContextPanel
          chat={chat}
          state={state}
          globalItem={globalItem}
          globalKey={globalKey}
          globalOff={globalOff}
          committed={committed}
          drafts={attachments}
          sentTurn={sentTurn}
          initialMeta={`${formatTokens(estimateTokens(chat.globalContext?.text ?? ""))} · ${
            chat.globalContext?.bytes ?? 0
          } B`}
          onJumpToTurn={jumpToTurn}
          onSummariseSession={onSummariseSession}
          onStartResearch={onStartResearch}
          onOpenItem={openItem}
          canOpenDocuments={canOpenDocuments}
          grantStates={grantStates}
        />

      {/* The entry region: add a source, then say something. One surface. */}
      <div className="chat-entry">
        {canAttachContext ? (
        <form className="chat-attach-form" onSubmit={addFromForm}>
          <label className="chat-attach-field chat-attach-path">
            <span className="sr-only">Path or URL</span>
            <input
              aria-label="Context path or URL"
              value={attachPath}
              onChange={(event) => {
                setAttachPath(event.target.value);
                setDocumentError(null);
              }}
              placeholder="Attach a path or URL…"
            />
          </label>
          <button type="submit" className="btn secondary" disabled={attachPath.trim().length === 0}>
            Add
          </button>
        </form>
        ) : null}

        <form className="composer" onSubmit={submit}>
          <label className="sr-only" htmlFor="chat-prompt">
            Message the agent
          </label>
          <textarea
            id="chat-prompt"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onComposerKeyDown}
            placeholder="Message the agent…"
            rows={2}
          />
          <button
            type="submit"
            className="btn primary composer-send"
            disabled={draft.trim().length === 0}
          >
            <Icon name="send" /> <span>Send</span>
          </button>
        </form>
      </div>
      </div>

      {document !== null ? (
        <div className="doc-viewer-backdrop">
          <section
            className="doc-viewer"
            role="dialog"
            aria-modal="true"
            aria-label={`Document ${document.path}`}
          >
            <header className="doc-viewer-head">
              <span className="mono doc-viewer-path">{document.path}</span>
              <button
                type="button"
                className="btn ghost"
                aria-label="Close document"
                onClick={() => {
                  setDocument(null);
                  setSelection(null);
                }}
              >
                ×
              </button>
            </header>
            <ol className="doc-viewer-lines">
              {lines.map((line, index) => {
                const number = index + 1;
                const selected =
                  selection !== null && number >= selection.start && number <= selection.end;
                return (
                  <li
                    key={number}
                    className={selected ? "is-selected" : undefined}
                    {...citationAttributes({
                      kind: "range",
                      path: document.path,
                      start: number,
                      end: number,
                      label: `${document.path}:${number}`,
                    })}
                  >
                    <button
                      type="button"
                      className="doc-viewer-line"
                      aria-label={`Line ${number}`}
                      onClick={(event) => selectLine(number, event.shiftKey)}
                    >
                      <span className="doc-viewer-line-no">{number}</span>
                      <span className="mono doc-viewer-line-text">{line.length === 0 ? " " : line}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <footer className="doc-viewer-actions">
              <span className="muted">
                {selection === null
                  ? "Click a line, then shift-click another to select a range."
                  : `Lines ${selection.start}–${selection.end}`}
              </span>
              <button
                type="button"
                className="btn secondary"
                disabled={selection === null}
                onClick={addSelection}
              >
                Add range
              </button>
              <button type="button" className="btn primary" onClick={addWholeDocument}>
                Add whole file
              </button>
            </footer>
          </section>
        </div>
      ) : null}

    </section>
  );
};

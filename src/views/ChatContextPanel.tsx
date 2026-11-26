// The chat context panel — the session's context ledger.
//
// The session is a journal: every prompt, every context item, every model or
// thinking change is an event in it. This panel is one *view* over that log —
// the transcript above is another. It therefore renders a single ordered list,
// each row carrying its state in a fixed gutter (`initial` · `turn n` ·
// `draft`), so nothing needs repeating in group headings and a row can point
// straight back at the turn it belongs to.
//
// Render + one local disclosure (the research-subject field); no transport.

import { useState, type ReactNode } from "react";

import type { ContextItem } from "../client";
import type { ChatState, ContextAttachment, SettingEntry } from "../engine/chat-state";
import type { EngineChat } from "../engine/useEngineSession";
import { contextItemKey, contextItemLabel } from "../engine/context";
import { ChatModal } from "./ChatModal";

export interface ChatContextPanelProps {
  readonly chat: EngineChat;
  readonly state: ChatState;
  /** The global block as a chip, when the session has one. */
  readonly globalItem: ContextItem | null;
  readonly globalKey: string | null;
  readonly globalOff: boolean;
  /** Committed chips (already carried by a message), drafts excluded. */
  readonly committed: readonly ContextAttachment[];
  /** The draft chips — not in the session until `Send`. */
  readonly drafts: readonly ContextAttachment[];
  /** User turn that first carried an item. */
  readonly sentTurn: ReadonlyMap<string, number>;
  /** `tokens · bytes` for the initial block, computed by the caller. */
  readonly initialMeta: string;
  /**
   * Summarise another conversation into this one: the host reads that session
   * and tasks the model with it. Absent, the panel falls back to typing a
   * subject (what a host without session access can do).
   */
  readonly onSummariseSession?: (path: string, name: string) => void;
  /** Open a temporal research session on this subject. */
  readonly onStartResearch?: (subject: string) => void;
  /** Scroll the transcript to a turn (the panel and the thread share a source). */
  readonly onJumpToTurn: (turn: number) => void;
  readonly onOpenItem: (item: ContextItem) => void;
  /** Whether the host can read a document at all. Off: rows are labels, no ↗. */
  readonly canOpenDocuments: boolean;
  /**
   * Context items whose grant is used up, keyed by item key. The row stays in
   * the ledger (the journal is the record) and is greyed with its state: it is
   * what the session saw, no longer something the model may act through.
   */
  readonly grantStates?: Readonly<Record<string, "spent" | "expired">>;
}

/**
 * What a row *is*: its kind, narrowed to the categories this page produces. A
 * note that starts with a known preamble is a workspace guideline or the initial
 * environment text, and says so — otherwise a row is only a sentence and the
 * owner has to guess what they are looking at (owner, 2026-11-18).
 */
const categoryOf = (item: ContextItem): string => {
  if (item.kind !== "note") return item.kind;
  const text = (item.text ?? "").trimStart();
  if (text.startsWith("Workspace: ")) return "workspace";
  if (text.startsWith("Environment: ")) return "initial";
  if (text.startsWith("Conversation \"")) return "summary";
  return "note";
};

/** Chat summaries and research threads read as sources, not files. */
const isSource = (item: ContextItem): item is ContextItem & { kind: "chat" | "research" } =>
  item.kind === "chat" || item.kind === "research";

const openable = (item: ContextItem): boolean =>
  item.kind === "file" || item.kind === "range";

const settingLabel = (entry: SettingEntry): string =>
  entry.key === "model" ? `model → ${entry.value}` : `thinking → ${entry.value}`;

export const ChatContextPanel = (props: ChatContextPanelProps) => {
  const {
    chat,
    state,
    globalItem,
    globalKey,
    globalOff,
    committed,
    drafts,
    sentTurn,
    initialMeta,
    onJumpToTurn,
    onOpenItem,
    canOpenDocuments,
    grantStates,
    onSummariseSession,
    onStartResearch,
  } = props;

  // One disclosure, two intents: a summary of another chat, or a research
  // subject. Both become draft rows — nothing enters the session until Send.
  const [adding, setAdding] = useState<"chat" | "research" | null>(null);
  const [subject, setSubject] = useState("");
  const [pickedPath, setPickedPath] = useState<string | null>(null);
  // Collapsed by default: the context is reference, the composer is the work
  // (owner, 2026-11-02).
  const [collapsed, setCollapsed] = useState(true);

  const submitSource = (): void => {
    if (adding === "research" && onStartResearch !== undefined) {
      const value = subject.trim();
      if (value.length === 0) return;
      onStartResearch(value);
      setAdding(null);
      setSubject("");
      return;
    }
    if (adding === "chat" && onSummariseSession !== undefined) {
      const picked = state.sessions.find((session) => session.path === pickedPath);
      if (picked !== undefined) {
        const name =
          picked.name ?? picked.path.split("/").filter(Boolean).at(-1) ?? picked.path;
        onSummariseSession(picked.path, name);
      }
      setAdding(null);
      setPickedPath(null);
      return;
    }
    const value = subject.trim();
    if (value.length === 0 || adding === null) return;
    chat.attach({ kind: adding, text: value });
    setSubject("");
    setAdding(null);
  };

  const nothing =
    globalItem === null &&
    committed.length === 0 &&
    drafts.length === 0 &&
    state.settings.length === 0;

  type TimelineRow = {
    readonly key: string;
    readonly turn: number;
    readonly rank: number;
    readonly state: string;
    readonly tone: "sent" | "setting" | "spent";
    readonly source: boolean;
    readonly body: ReactNode;
  };

  const timeline: TimelineRow[] = [];
  for (const attachment of committed) {
    const label = contextItemLabel(attachment.item);
    const turn = sentTurn.get(contextItemKey(attachment.item)) ?? null;
    const grant = grantStates?.[contextItemKey(attachment.item)];
    timeline.push({
      key: attachment.id,
      turn: turn ?? -1,
      // Context goes before a setting that landed on the same turn.
      rank: 0,
      state: grant ?? (turn === null ? "sent" : `turn ${turn}`),
      tone: grant === undefined ? "sent" : "spent",
      source: isSource(attachment.item),
      body: (
        <span className="cx-row-label">
          <span className="cx-row-kind mono">{categoryOf(attachment.item)}</span>
          <button
            type="button"
            className="cx-row-button"
            title={
              grant !== undefined
                ? `${label} — ${grant}: it was sent, and its grant cannot be used again`
                : turn === null
                  ? `${label} — in the session`
                  : `${label} — jump to the turn it was sent with`
            }
            onClick={() => {
              if (turn !== null) onJumpToTurn(turn);
            }}
            disabled={turn === null}
          >
            <span className="chat-context-source mono">{label}</span>
          </button>
          {canOpenDocuments && openable(attachment.item) ? (
            <button
              type="button"
              className="cx-row-open"
              aria-label={`Preview ${label}`}
              onClick={() => onOpenItem(attachment.item)}
            >
              ↗
            </button>
          ) : null}
        </span>
      ),
    });
  }
  for (const entry of state.settings) {
    timeline.push({
      key: entry.id,
      turn: entry.turn,
      rank: 1,
      state: entry.turn === 0 ? "pre" : `turn ${entry.turn}`,
      tone: "setting",
      source: false,
      body: (
        <button
          type="button"
          className="cx-row-label cx-row-button"
          title={
            entry.turn === 0
              ? "Changed before the first prompt"
              : "Jump to the turn it changed on"
          }
          onClick={() => onJumpToTurn(entry.turn)}
          disabled={entry.turn === 0}
        >
          <span className="chat-context-source mono">{settingLabel(entry)}</span>
        </button>
      ),
    });
  }
  timeline.sort((a, b) => a.turn - b.turn || a.rank - b.rank);

  return (
    <div
      className={`chat-context cx-ledger${collapsed ? " is-collapsed" : ""}`}
      aria-label="Context"
    >
      <div className="cx-ledger-head">
        {/* The whole title is the control: label, count and arrow in one. */}
        <button
          type="button"
          className="cx-ledger-toggle"
          aria-expanded={!collapsed}
          title={collapsed ? "Show the context ledger" : "Hide the context ledger"}
          onClick={() => setCollapsed((open) => !open)}
        >
          <span>Context</span>
          <span className="cx-ledger-arrow" aria-hidden="true">
            {collapsed ? "▸" : "▾"}
          </span>
          <span className="cx-ledger-count">
            {committed.length} in session · {drafts.length} pending
          </span>
        </button>
        {collapsed ? null : (
        <span className="cx-ledger-adds">
          <button
            type="button"
            className="btn secondary cx-ledger-add"
            title="Bring a summary of another conversation into this one's context"
            onClick={() => {
              setAdding("chat");
              setSubject("");
            }}
          >
            + summary
          </button>
          <button
            type="button"
            className="btn secondary cx-ledger-add"
            title="Start a research thread on a subject — it enters the context as a draft"
            onClick={() => {
              setAdding("research");
              setSubject("");
            }}
          >
            + research
          </button>
        </span>
        )}
      </div>

      {/* Nothing in the ledger: one centred line in the panel's whole area. As
          soon as any context exists the placeholder is gone and the list is the
          panel. */}
      {collapsed ? null : nothing ? (
        <p className="chat-context-empty is-center">
          Empty — add a path to give the assistant context.
        </p>
      ) : (
      <ul className="cx-ledger-list">
        {globalItem === null ? null : (
          <li className={`cx-row is-initial${globalOff ? " is-off" : ""}`}>
            <span className="cx-row-state">{globalOff ? "off" : "initial"}</span>
            <span className="cx-row-label">
              <span className="cx-row-kind mono">{categoryOf(globalItem)}</span>
              <span className="chat-context-source mono">{contextItemLabel(globalItem)}</span>
              <span className="chat-context-tokens">{initialMeta}</span>
            </span>
            <button
              type="button"
              className="cx-row-action"
              aria-pressed={!globalOff}
              title={
                globalOff
                  ? "Switched off — not injected"
                  : "Provisioned once, at the first prompt"
              }
              onClick={() => {
                if (globalKey !== null) chat.toggleInitial?.(globalKey);
              }}
            >
              {globalOff ? "off" : "on"}
            </button>
          </li>
        )}

        {/* One journal order: context and settings interleaved by the turn they
            landed on. A model change at turn 2 belongs before context from
            turn 3, not in a block of its own. */}
        {timeline.map((row) => (
          <li
            key={row.key}
            className={`cx-row is-${row.tone}${row.source ? " is-source" : ""}`}
            aria-disabled={row.tone === "spent" ? true : undefined}
          >
            <span className="cx-row-state">{row.state}</span>
            {row.body}
          </li>
        ))}

        {drafts.map((attachment) => {
          const label = contextItemLabel(attachment.item);
          return (
            <li
              key={attachment.id}
              className={`cx-row is-draft${isSource(attachment.item) ? " is-source" : ""}`}
            >
              <span className="cx-row-state">draft</span>
              <span className="cx-row-label">
                {/* The remove control sits first: at the row's left edge the owner
                    can reach it without scrolling the label. */}
                <button
                  type="button"
                  className="ctx-chip-remove"
                  aria-label={`Remove ${label}`}
                  onClick={() => chat.detach(attachment.id)}
                >
                  ×
                </button>
                <span className="cx-row-kind mono">{categoryOf(attachment.item)}</span>
                <button
                  type="button"
                  className="cx-row-button"
                  title={`${label} — sent with the next message`}
                  onClick={() => onOpenItem(attachment.item)}
                  disabled={!openable(attachment.item) && !isSource(attachment.item)}
                >
                  <span className="chat-context-source mono">{label}</span>
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      )}

      {adding === null ? null : (
        <ChatModal
          title={adding === "chat" ? "Summarise another chat" : "Start research"}
          hint={
            adding === "chat"
              ? onSummariseSession === undefined
                ? "The summary of another conversation joins this session as a draft — nothing is sent until you do."
                : "The chosen conversation is attached and the model is asked to summarise it here."
              : onStartResearch === undefined
                ? "The subject joins this session as a draft research item; the next prompt asks the agent to run it."
                : "A temporal session opens on this subject; its notes come back here when the research is done."
          }
          confirm={adding === "chat" ? "Summarise it" : "Start research"}
          confirmDisabled={
            adding === "chat" && onSummariseSession !== undefined
              ? pickedPath === null
              : subject.trim().length === 0
          }
          onConfirm={submitSource}
          onCancel={() => {
            setAdding(null);
            setSubject("");
          }}
        >
          {adding === "chat" && onSummariseSession !== undefined ? (
            <ul className="chat-modal-list" aria-label="Conversations to summarise">
              {state.sessions.map((session) => {
                const name =
                  session.name ?? session.path.split("/").filter(Boolean).at(-1) ?? session.path;
                return (
                  <li key={session.path}>
                    <label className="chat-modal-option">
                      <input
                        type="radio"
                        name="chat-summary-source"
                        value={session.path}
                        checked={pickedPath === session.path}
                        onChange={() => setPickedPath(session.path)}
                      />
                      <span>{name}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          ) : (
          <label className="chat-modal-field">
            <span>{adding === "chat" ? "Which conversation?" : "Research subject"}</span>
            <input
              aria-label={adding === "chat" ? "Chat to summarise" : "Research subject"}
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              placeholder={
                adding === "chat" ? "e.g. office-planning" : "e.g. battery cycling data 2024"
              }
              autoFocus
            />
          </label>
          )}
        </ChatModal>
      )}
    </div>
  );
};

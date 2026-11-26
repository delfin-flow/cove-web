// The global chat history — one session store, newest first (S37).
//
// Presentational: the list and both actions come from the engine hook. Opening
// an entry resumes that session; New chat starts a fresh one in the same
// engine process. There is no per-directory history.

import type { SessionInfo } from "../client";
import type { EngineChat } from "../engine/useEngineSession";
import { Icon } from "../shell/icons";
import { AddToContextButton } from "./AddToContextButton";
import { citationAttributes, type Citation } from "./citation";

export interface ChatHistoryWidgetProps {
  readonly chat: EngineChat;
}

/** A short, stable label for a stored session. */
export const sessionTitle = (session: SessionInfo): string => {
  if (session.name !== undefined && session.name !== null && session.name.trim().length > 0) {
    return session.name.trim();
  }
  const timestamp = session.timestamp ?? "";
  const date = timestamp.slice(0, 10);
  if (date.length === 10) return `Chat ${date}`;
  if (session.id.length > 0) return `Chat ${session.id.slice(0, 8)}`;
  return "Untitled chat";
};

/** The whole-session citation: history entries have no source file. */
export const sessionCitation = (session: SessionInfo): Citation => {
  const title = sessionTitle(session);
  const date = (session.timestamp ?? "").slice(0, 10) || "unknown date";
  return {
    kind: "note",
    text: `Session ${title} (${date})`,
    label: title,
  };
};

/** A compact local date/time for the row. */
const sessionWhen = (session: SessionInfo): string => {
  const raw = session.timestamp ?? "";
  const parsed = Date.parse(raw);
  const ms = Number.isFinite(parsed) ? parsed : session.modified_ms ?? 0;
  if (ms <= 0) return "";
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export const ChatHistoryWidget = ({ chat }: ChatHistoryWidgetProps) => {
  const sessions = chat.state.sessions;
  const current = chat.state.session?.file ?? null;
  return (
    <section className="widget chat-history-widget" aria-label="Chat history">
      <header className="widget-head">
        <h2>Chat history</h2>
        <span className="panel-count">{sessions.length}</span>
        <button type="button" className="btn secondary chat-history-new" onClick={chat.newChat}>
          <Icon name="plus" size={12} /> <span>New chat</span>
        </button>
      </header>
      <div className="panel-body">
        {sessions.length === 0 ? (
          <p className="state empty">No chats yet.</p>
        ) : (
          <ul className="chat-history-list">
            {sessions.map((session) => {
              const active = current !== null && session.path === current;
              const citation = sessionCitation(session);
              return (
                <li key={session.path} className="citable-row" {...citationAttributes(citation)}>
                  <button
                    type="button"
                    className={`chat-history-row${active ? " is-current" : ""}`}
                    aria-current={active ? "true" : undefined}
                    onClick={() => {
                      if (!active) chat.switchSession(session.path);
                    }}
                  >
                    <span className="chat-history-title">{sessionTitle(session)}</span>
                    <span className="chat-history-when">{sessionWhen(session)}</span>
                    {active ? <span className="badge">current</span> : null}
                  </button>
                  <AddToContextButton citation={citation} onAttach={chat.attach} />
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
};

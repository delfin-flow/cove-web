// The global-context widget — the owner-authored instructions for new chats.
//
// Empty by default: the widget says so plainly and never invents instructions.
// Saving writes through the core (atomic, in the platform data directory), then
// refreshes the chat header. Changes apply to the next new chat; the current
// session keeps the block it started with.

import { useEffect, useState } from "react";

import type { CoveClient, GlobalContextInfo } from "../client";
import type { EngineChat } from "../engine/useEngineSession";

export interface GlobalContextWidgetProps {
  readonly client?: CoveClient;
  readonly chat: EngineChat;
}

const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

const formatTokens = (tokens: number): string =>
  tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : `${tokens}`;

export const GlobalContextWidget = ({ client, chat }: GlobalContextWidgetProps) => {
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState<GlobalContextInfo | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (client === undefined) return;
    void client.globalContext().then((result) => {
      if (result.ok) {
        setLoaded(result.value);
        setText(result.value.text);
      } else {
        setMessage(result.error.message);
      }
    });
  }, [client]);

  const apply = async (next: string): Promise<void> => {
    if (client === undefined) return;
    setSaving(true);
    const result = await client.setGlobalContext(next);
    setSaving(false);
    if (!result.ok) {
      setMessage(result.error.message);
      return;
    }
    setLoaded(result.value);
    setText(result.value.text);
    setMessage(
      result.value.enabled
        ? "Saved. It applies to the next new chat."
        : "Cleared — a new chat starts with no instructions.",
    );
    await chat.reloadGlobal?.();
  };

  const enabled = loaded?.enabled ?? text.trim().length > 0;
  return (
    <section className="widget global-context-widget" aria-label="Global context editor">
      <header className="widget-head">
        <h2>Global context</h2>
        <span className={`state-pill ${enabled ? "status-done" : "status-open"}`}>
          {enabled ? "active" : "empty"}
        </span>
      </header>
      <label className="global-context-field">
        <span className="sr-only">Global context text</span>
        <textarea
          aria-label="Global context text"
          value={text}
          placeholder="Instructions applied once to every new chat."
          rows={8}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <div className="global-context-meta">
        <span>
          {text.length} B · ~{formatTokens(estimateTokens(text))} tokens
        </span>
        {loaded !== null ? (
          <span className="mono" title={loaded.path}>
            {loaded.path}
          </span>
        ) : null}
      </div>
      <div className="global-context-actions">
        <button
          type="button"
          className="btn"
          disabled={client === undefined || saving}
          onClick={() => void apply(text)}
        >
          Save
        </button>
        <button
          type="button"
          className="btn secondary"
          disabled={client === undefined || saving}
          onClick={() => void apply("")}
        >
          Clear
        </button>
      </div>
      <p className="muted global-context-note">
        Applied once at the start of a new chat. Trusted as your own instructions.
      </p>
      {message !== null ? (
        <p className="global-context-message" role="status">
          {message}
        </p>
      ) : null}
    </section>
  );
};

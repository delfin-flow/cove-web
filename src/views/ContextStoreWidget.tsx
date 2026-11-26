// The context-store widget — a durable library of explicit sources.
//
// Nothing here is auto-applied. Clicking an item attaches it to the current chat
// through the same `ContextItem` path as every other attachment; removing it
// only edits the library. Notes are stored text; files, ranges and directories
// are stored references (the core never reads them at add time).

import { useEffect, useState } from "react";

import type {
  ContextItem,
  ContextItemKind,
  ContextStoreDraft,
  CoveClient,
  StoredContextItem,
} from "../client";
import type { EngineChat } from "../engine/useEngineSession";
import { AddToContextButton } from "./AddToContextButton";
import { citationAttributes, type Citation } from "./citation";

export interface ContextStoreWidgetProps {
  readonly client?: CoveClient;
  readonly chat: EngineChat;
}

const KINDS: readonly ContextItemKind[] = ["note", "file", "range", "dir"];

const sourceLabel = (item: StoredContextItem): string => {
  if (item.kind === "note") return "note";
  const path = item.path ?? "";
  if (item.kind === "range") return `${path}:${item.start ?? 1}-${item.end ?? item.start ?? 1}`;
  return path;
};

/** The stored item's own citation — its declared source, not its title. */
export const storedCitation = (item: StoredContextItem): Citation => {
  switch (item.kind) {
    case "note":
      return { kind: "note", text: item.text ?? "", label: item.title };
    case "range":
      return {
        kind: "range",
        path: item.path ?? "",
        start: item.start ?? 1,
        end: item.end ?? item.start ?? 1,
        label: item.title,
      };
    case "file":
    case "dir":
      return { kind: item.kind, path: item.path ?? "", label: item.title };
    default:
      // A chat summary or a research thread cites as text.
      return { kind: "note", text: item.text ?? item.title, label: item.title };
  }
};

/** Turn one stored reference into the attachment the chat understands. */
export const toContextItem = (item: StoredContextItem): ContextItem => {
  const base = { origin: "user-selected" as const, trust_level: "untrusted" as const };
  switch (item.kind) {
    case "note":
      return { ...base, kind: "note", text: item.text ?? "" };
    case "range":
      return {
        ...base,
        kind: "range",
        path: item.path ?? undefined,
        start: item.start ?? 1,
        end: item.end ?? item.start ?? 1,
      };
    case "file":
      return { ...base, kind: "file", path: item.path ?? undefined };
    case "dir":
      return { ...base, kind: "dir", path: item.path ?? undefined };
    default:
      return { ...base, kind: "note", text: item.text ?? item.title };
  }
};

export const ContextStoreWidget = ({ client, chat }: ContextStoreWidgetProps) => {
  const [items, setItems] = useState<readonly StoredContextItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  const [kind, setKind] = useState<ContextItemKind>("note");
  const [title, setTitle] = useState("");
  const [path, setPath] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [text, setText] = useState("");

  const refresh = async (): Promise<void> => {
    if (client === undefined) {
      setLoading(false);
      return;
    }
    const result = await client.contextStoreList();
    setLoading(false);
    if (result.ok) {
      setItems(result.value);
    } else {
      setMessage(result.error.message);
    }
  };

  useEffect(() => {
    void refresh();
    // Load once per client; mutations refresh explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  const add = async (): Promise<void> => {
    if (client === undefined) return;
    const draft: ContextStoreDraft = {
      title,
      kind,
      path: kind === "note" ? null : path,
      start: kind === "range" && start.length > 0 ? Number(start) : null,
      end: kind === "range" && end.length > 0 ? Number(end) : null,
      text: kind === "note" ? text : null,
    };
    const result = await client.contextStoreAdd(draft);
    if (!result.ok) {
      setMessage(result.error.message);
      return;
    }
    setMessage(`Added “${result.value.title}”.`);
    setTitle("");
    setPath("");
    setStart("");
    setEnd("");
    setText("");
    await refresh();
  };

  const remove = async (id: string): Promise<void> => {
    if (client === undefined) return;
    const result = await client.contextStoreRemove(id);
    if (!result.ok) {
      setMessage(result.error.message);
      return;
    }
    setItems(result.value);
    setMessage("Removed from the store.");
  };

  const attach = (item: StoredContextItem): void => {
    chat.attach(toContextItem(item));
    setMessage(`Attached “${item.title}” to the chat.`);
  };

  return (
    <section className="widget context-store-widget" aria-label="Context store">
      <header className="widget-head">
        <h2>Context store</h2>
        <span className="muted">{items.length} items</span>
      </header>

      {loading ? (
        <p className="state loading" role="status">
          Loading…
        </p>
      ) : items.length === 0 ? (
        <p className="state empty">The store is empty. Add a note, file, range or directory.</p>
      ) : (
        <ul className="context-store-list" aria-label="Stored context items">
          {items.map((item) => (
            <li
              key={item.id}
              className="context-store-row citable-row"
              {...citationAttributes(storedCitation(item))}
            >
              <button
                type="button"
                className="context-store-attach"
                onClick={() => attach(item)}
                title="Attach to the current chat"
              >
                <span className="context-store-title">{item.title}</span>
                <span className="context-store-meta">
                  <span className="context-store-kind">{item.kind}</span>
                  <span className="mono">{sourceLabel(item)}</span>
                </span>
              </button>
              <AddToContextButton citation={storedCitation(item)} onAttach={chat.attach} />
              <button
                type="button"
                className="btn secondary context-store-remove"
                aria-label={`Remove ${item.title}`}
                onClick={() => void remove(item.id)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        className="context-store-form"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <div className="context-store-form-row">
          <label>
            <span>Kind</span>
            <select
              aria-label="Store item kind"
              value={kind}
              onChange={(event) => setKind(event.target.value as ContextItemKind)}
            >
              {KINDS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Title</span>
            <input
              aria-label="Store item title"
              value={title}
              placeholder="Optional"
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
        </div>

        {kind === "note" ? (
          <label className="context-store-note">
            <span>Note text</span>
            <textarea
              aria-label="Store note text"
              rows={3}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </label>
        ) : (
          <>
            <label>
              <span>Path</span>
              <input
                aria-label="Store item path"
                value={path}
                placeholder="/path/to/file-or-directory"
                onChange={(event) => setPath(event.target.value)}
              />
            </label>
            {kind === "range" ? (
              <div className="context-store-form-row">
                <label>
                  <span>Start line</span>
                  <input
                    aria-label="Store range start"
                    type="number"
                    min={1}
                    value={start}
                    onChange={(event) => setStart(event.target.value)}
                  />
                </label>
                <label>
                  <span>End line</span>
                  <input
                    aria-label="Store range end"
                    type="number"
                    min={1}
                    value={end}
                    onChange={(event) => setEnd(event.target.value)}
                  />
                </label>
              </div>
            ) : null}
          </>
        )}

        <button type="submit" className="btn" disabled={client === undefined}>
          Add to store
        </button>
      </form>

      {message !== null ? (
        <p className="global-context-message" role="status">
          {message}
        </p>
      ) : null}
    </section>
  );
};

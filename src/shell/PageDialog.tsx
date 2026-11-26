// The page manager dialog: create, rename/rebind, and remove a rail page.
//
// Presentational only — every action goes through the callbacks the shell
// receives, which the application wires to the typed client. The rail's `+`
// opens `add`, the page menu opens `edit` or `remove`.

import { useEffect, useRef, useState } from "react";

import type { ViewSummary, WorkspaceSummary } from "../client";
import { Icon } from "./icons";

/** The values the page dialog edits. */
export interface PageDraft {
  readonly title: string;
  readonly dir: string;
  /** A view id, or an empty string to keep the current view. */
  readonly view: string;
}

export type PageActionResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string };

export type PageDialogRequest =
  | { readonly mode: "add" }
  | { readonly mode: "edit"; readonly workspace: WorkspaceSummary }
  | { readonly mode: "remove"; readonly workspace: WorkspaceSummary };

export interface PageDialogProps {
  readonly request: PageDialogRequest;
  readonly views: readonly ViewSummary[];
  readonly onSave: (draft: PageDraft, id?: string) => Promise<PageActionResult>;
  readonly onRemove: (id: string) => Promise<PageActionResult>;
  readonly onPickFolder: (start?: string) => Promise<string | null>;
  readonly onClose: () => void;
}

const defaultView = (views: readonly ViewSummary[]): string =>
  views.find((view) => view.id === "home")?.id ?? views[0]?.id ?? "home";

export const PageDialog = ({
  request,
  views,
  onSave,
  onRemove,
  onPickFolder,
  onClose,
}: PageDialogProps) => {
  const editing = request.mode === "edit" ? request.workspace : null;
  const [title, setTitle] = useState(editing?.title ?? "");
  const [dir, setDir] = useState(editing?.focus ?? "");
  const [view, setView] = useState(editing?.view ?? defaultView(views));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (request.mode === "remove") return;
    titleRef.current?.focus();
  }, [request]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const run = async (action: () => Promise<PageActionResult>): Promise<void> => {
    setBusy(true);
    setError(null);
    const result = await action();
    setBusy(false);
    if (result.ok) {
      onClose();
    } else {
      setError(result.message);
    }
  };

  const browse = async (): Promise<void> => {
    const picked = await onPickFolder(dir.length > 0 ? dir : undefined);
    if (picked !== null) setDir(picked);
  };

  if (request.mode === "remove") {
    return (
      <div className="page-scrim" role="presentation" onClick={onClose}>
        <div
          className="page-dialog"
          role="dialog"
          aria-modal="true"
          aria-label={`Remove ${request.workspace.title}`}
          onClick={(event) => event.stopPropagation()}
        >
          <header className="page-dialog-head">
            <h2>Remove page</h2>
            <button type="button" className="btn icon" aria-label="Close" onClick={onClose}>
              <Icon name="close" />
            </button>
          </header>
          <p>
            Remove <strong>{request.workspace.title}</strong> from the rail? The directory
            and its files stay on disk.
          </p>
          {error === null ? null : (
            <p className="state degraded" role="alert">
              {error}
            </p>
          )}
          <footer className="page-dialog-actions">
            <button type="button" className="btn secondary" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => void run(() => onRemove(request.workspace.id))}
            >
              Remove
            </button>
          </footer>
        </div>
      </div>
    );
  }

  return (
    <div className="page-scrim" role="presentation" onClick={onClose}>
      <form
        className="page-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={editing === null ? "Add page" : `Edit ${editing.title}`}
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => onSave({ title, dir, view }, editing?.id));
        }}
      >
        <header className="page-dialog-head">
          <h2>{editing === null ? "Add page" : "Edit page"}</h2>
          <button type="button" className="btn icon" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>

        <label className="page-field">
          <span>Title</span>
          <input
            ref={titleRef}
            aria-label="Title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Client A"
            required
          />
        </label>

        <label className="page-field">
          <span>Directory</span>
          <div className="page-field-row">
            <input
              aria-label="Directory"
              value={dir}
              onChange={(event) => setDir(event.target.value)}
              placeholder="/path/to/a/project"
              required
            />
            <button type="button" className="btn secondary" onClick={() => void browse()}>
              Browse…
            </button>
          </div>
        </label>

        <label className="page-field">
          <span>View</span>
          <select
            aria-label="View"
            value={view}
            onChange={(event) => setView(event.target.value)}
          >
            {editing === null ? null : <option value="">Keep current view</option>}
            {views.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.title}
                {entry.bound ? " (in use)" : ""}
              </option>
            ))}
          </select>
        </label>

        {error === null ? null : (
          <p className="state degraded" role="alert">
            {error}
          </p>
        )}

        <footer className="page-dialog-actions">
          <button type="button" className="btn secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {editing === null ? "Add page" : "Save"}
          </button>
        </footer>
      </form>
    </div>
  );
};

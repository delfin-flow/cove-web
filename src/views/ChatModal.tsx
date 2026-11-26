// A widget-scoped modal.
//
// Actions that need input (adding a chat summary, starting a research thread)
// must not push the panel around or reveal hidden controls in place. They open
// this instead: a full-cover overlay **inside the widget**, so the rest of the
// window stays usable and the widget keeps its own scope.
//
// Presentational: the caller owns the form state and the submit handler.

import type { ReactNode } from "react";

export interface ChatModalProps {
  readonly title: string;
  readonly hint?: string;
  readonly children: ReactNode;
  readonly confirm: string;
  readonly confirmDisabled?: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export const ChatModal = ({
  title,
  hint,
  children,
  confirm,
  confirmDisabled = false,
  onConfirm,
  onCancel,
}: ChatModalProps) => (
  <div className="chat-modal-scope" role="presentation" onMouseDown={onCancel}>
    <section
      className="chat-modal"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <header className="chat-modal-head">
        <h3>{title}</h3>
        <button type="button" className="chat-modal-close" aria-label="Close" onClick={onCancel}>
          ×
        </button>
      </header>
      {hint === undefined ? null : <p className="chat-modal-hint">{hint}</p>}
      <div className="chat-modal-body">{children}</div>
      <footer className="chat-modal-actions">
        <button type="button" className="btn ghost" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={confirmDisabled}
          onClick={onConfirm}
        >
          {confirm}
        </button>
      </footer>
    </section>
  </div>
);

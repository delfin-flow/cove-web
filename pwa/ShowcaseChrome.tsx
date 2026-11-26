/** The model panel — chrome around the real widget, part of the PWA entry. */

import { useEffect, useState } from "react";

import { formatBytes, type BrowserRuntime, type ModelState } from "../src/browser";

const phaseLabel = (state: ModelState): string => {
  switch (state.phase) {
    case "idle":
      return "Not downloaded";
    case "downloading":
      return "Downloading weights…";
    case "initialising":
      return "Preparing the model…";
    case "ready":
      return "Ready — answers run in this tab";
    case "error":
      return "Failed";
  }
};

/** The only place that starts a model download — an explicit click, every time. */
export const ModelPanel = ({
  runtime,
  attention = false,
}: {
  readonly runtime: BrowserRuntime;
  /** The page is asking for this control (the model is not loaded). */
  readonly attention?: boolean;
}) => {
  const [state, setState] = useState<ModelState>(() => runtime.modelState());

  useEffect(() => runtime.onModelState(setState), [runtime]);

  // Probe Cache Storage; a probe never fetches weights.
  useEffect(() => {
    void runtime.inspectCache();
  }, [runtime]);

  const busy = state.phase === "downloading" || state.phase === "initialising";
  const percent =
    state.total > 0 ? Math.min(100, Math.round((state.received / state.total) * 100)) : 0;
  const action = (() => {
    if (state.phase === "ready") return "Model loaded";
    if (busy) return "Working…";
    if (state.phase === "error") return `Retry download (${formatBytes(runtime.model.bytes)})`;
    if (state.cached) return "Load model (already downloaded)";
    return `Download ${formatBytes(runtime.model.bytes)} & start`;
  })();

  return (
    <section
      className={`pwa-model${attention ? " is-calling is-lit" : ""}`}
      aria-label="In-browser model"
      aria-live={attention ? "polite" : undefined}
    >
      <header className="pwa-panel-head">
        <span className="pwa-kicker">Model</span>
      </header>
      <div className="pwa-model-title">
        <strong>{runtime.model.name}</strong>
        <span className="pwa-muted">{formatBytes(runtime.model.bytes)}</span>
      </div>
      <div className="pwa-model-line">
        <button
          type="button"
          className="pwa-button"
          disabled={busy || state.phase === "ready"}
          onClick={() => {
            void runtime.load().catch(() => {
              // The worker reports the failure; the panel renders its state.
            });
          }}
        >
          {action}
        </button>
        <span className="pwa-muted" role="status">
          {state.phase === "idle" && state.cached
            ? "Downloaded — load it to chat"
            : phaseLabel(state)}
        </span>
      </div>
      {busy ? (
        <div className="pwa-progress" aria-label="Model download progress">
          <div className="pwa-progress-track">
            <div className="pwa-progress-bar" style={{ width: `${percent}%` }} />
          </div>
          <span className="pwa-muted">
            {percent}% · {formatBytes(state.received)} of {formatBytes(state.total)}
            {state.file !== null ? ` · ${state.file}` : ""}
          </span>
        </div>
      ) : null}
      {state.phase === "error" ? (
        <p className="pwa-error">
          The download did not finish. Retry is safe — nothing is half-applied.
        </p>
      ) : null}
      {!state.cached && state.phase === "idle" ? (
        <p className="pwa-muted">
          {`${runtime.model.note}. Weights come from the Hugging Face CDN on first use.`}
        </p>
      ) : null}
    </section>
  );
};

/** The only place that starts a model download — an explicit click, every time. */

// The Resources panel — browser capabilities the owner hands over.
//
// A resource is granted by the click that uses it: that click is also the
// gesture the browser requires for the permission, which is why there is no
// separate permission button. What is granted is shown as a badge on its row.

export interface ResourcesPanelProps {
  /** Resource currently being read (its permission is in flight). */
  readonly busy: string | null;
  readonly onGrantResource: (kind: "location" | "clipboard") => void;
  /** Opens the payment mandate dialog (one charge, granted by that click). */
  readonly onPay: () => void;
  /** Take the one-use mandate back before it is spent. */
  readonly onRevokePayment: () => void;
  /** The amount the last mandate charged, if any. */
  readonly charged: number | null;
  readonly canLocate: boolean;
  readonly canClipboard: boolean;
  readonly states: {
    readonly location: "none" | "granted";
    readonly clipboard: "none" | "granted";
    readonly payment: "none" | "available" | "spent";
  };
}

const BADGE: Record<string, string> = {
  none: "not granted",
  granted: "granted",
  available: "granted",
  spent: "used — grant again",
};

export const ResourcesPanel = ({
  busy,
  onGrantResource,
  onPay,
  onRevokePayment,
  charged,
  canLocate,
  canClipboard,
  states,
}: ResourcesPanelProps) => (
  <section className="pwa-skills" aria-label="Resources">
    <header className="pwa-panel-head">
      <span className="pwa-kicker">Resources</span>
    </header>
    <div className="pwa-panel-body">
    <ul className="pwa-skill-list">
      <li className="pwa-skill">
        <div className="pwa-skill-text">
          Location
          <span className={`pwa-badge is-${states.location}`}>
            {states.location === "granted" ? BADGE.granted : BADGE.none}
          </span>
        </div>
        <button
          type="button"
          className="pwa-button"
          disabled={busy !== null || !canLocate}
          title={
            canLocate
              ? "Ask the browser once and add the coordinates to the context"
              : "This browser exposes no geolocation"
          }
          onClick={() => onGrantResource("location")}
        >
          {busy === "location" ? "Asking…" : "Use location"}
        </button>
      </li>

      <li className="pwa-skill">
        <div className="pwa-skill-text">
          Payment
          <span
            className={`pwa-badge ${
              states.payment === "available" ? "is-granted" : `is-${states.payment}`
            }`}
          >
            {BADGE[states.payment]}
          </span>
        </div>
        <button
          type="button"
          className="pwa-button"
          disabled={busy !== null || states.payment === "available"}
          title="Grant one charge: a dummy card, one use, spent whether it succeeds or fails"
          onClick={onPay}
        >
          {states.payment === "available"
            ? "Granted · 1 use"
            : charged === null
              ? "Grant payment once"
              : `Charged £${charged.toFixed(2)}`}
        </button>
        {states.payment === "available" ? (
          <button
            type="button"
            className="pwa-button pwa-revoke"
            title="Take the mandate back — no charge can be made after this"
            onClick={onRevokePayment}
          >
            Revoke
          </button>
        ) : null}
      </li>

      <li className="pwa-skill">
        <div className="pwa-skill-text">
          Clipboard
          <span className={`pwa-badge is-${states.clipboard}`}>
            {states.clipboard === "granted" ? BADGE.granted : BADGE.none}
          </span>
        </div>
        <button
          type="button"
          className="pwa-button"
          disabled={busy !== null || !canClipboard}
          title={
            canClipboard
              ? "Read the clipboard once and add its text to the context"
              : "This browser exposes no clipboard to read"
          }
          onClick={() => onGrantResource("clipboard")}
        >
          {busy === "clipboard" ? "Reading…" : "Use clipboard"}
        </button>
      </li>
    </ul>
    </div>
  </section>
);

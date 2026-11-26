// The minimal generic lens host (S07).
//
// One component renders any `LensView`. It never knows a specific view: the
// envelope decides identity and health, and the lens-specific payload is
// rendered by a registry keyed on the lens id, with a generic fallback. A
// bespoke React component per view is deliberately not built here — S08 owns
// the final layout, S26 owns the declarative runtime.

import {
  type LensView,
  type MarkdownLensPayload,
  type OfficeLensPayload,
} from "../client";
import type { LensState } from "./lens-state";

const OfficePayload = ({ data }: { readonly data: OfficeLensPayload }) => {
  const sections = data.plan?.sections ?? [];
  return (
    <div className="lens-payload">
      <dl className="facts">
        <dt>Root</dt>
        <dd>{data.root ?? "?"}</dd>
        <dt>Plan</dt>
        <dd>{sections.length} sections</dd>
        <dt>Handoffs</dt>
        <dd>{data.handoffs?.length ?? 0}</dd>
        <dt>Todo</dt>
        <dd>{data.todo?.length ?? 0}</dd>
        <dt>Docs</dt>
        <dd>{data.docs?.length ?? 0}</dd>
      </dl>
      {sections.map((section, index) => (
        <section key={`${section.title}-${index}`} className="plan-section">
          <h3>
            {section.title}
            {section.active ? <span className="badge">now</span> : null}
          </h3>
          <ul>
            {section.items.map((item, itemIndex) => (
              <li key={`${item.what}-${itemIndex}`}>
                {item.what}
                {item.next_action !== undefined && item.next_action !== null ? (
                  <span className="next"> → {item.next_action}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};

const MarkdownPayload = ({ data }: { readonly data: MarkdownLensPayload }) => (
  <div className="lens-payload">
    <dl className="facts">
      <dt>Path</dt>
      <dd>{data.path}</dd>
      <dt>Title</dt>
      <dd>{data.title ?? "(untitled)"}</dd>
      <dt>Size</dt>
      <dd>{data.bytes} bytes</dd>
    </dl>
    {data.binary ? (
      <p className="degraded">Binary file — not rendered.</p>
    ) : (
      <ol className="headings">
        {data.headings.map((heading, index) => (
          <li key={`${heading.text}-${index}`} style={{ marginLeft: (heading.level - 1) * 12 }}>
            {heading.text}
          </li>
        ))}
      </ol>
    )}
  </div>
);

const payloadFor = (view: LensView) => {
  switch (view.lens) {
    case "office":
      return <OfficePayload data={view.data as OfficeLensPayload} />;
    case "markdown":
      return <MarkdownPayload data={view.data as MarkdownLensPayload} />;
    default:
      return <pre className="raw">{JSON.stringify(view.data, null, 2)}</pre>;
  }
};

const Frame = ({
  focus,
  lens,
  children,
}: {
  readonly focus: string;
  readonly lens: string | null;
  readonly children: React.ReactNode;
}) => (
  <article className="lens-host" aria-label="Lens view">
    <header>
      <span className="lens-id">{lens ?? "(no lens)"}</span>
      <span className="focus" title={focus}>
        {focus}
      </span>
    </header>
    {children}
  </article>
);

export const LensHost = ({ state }: { readonly state: LensState }) => {
  switch (state.kind) {
    case "loading":
      return (
        <Frame focus={state.focus} lens={null}>
          <p className="state loading" role="status">
            Loading {state.focus} …
          </p>
        </Frame>
      );
    case "error":
      return (
        <Frame focus={state.focus} lens={null}>
          <p className="state error" role="alert">
            {state.message}
          </p>
        </Frame>
      );
    case "empty":
      return (
        <Frame focus={state.focus} lens={null}>
          <p className="state empty">No lens applies to this focus.</p>
        </Frame>
      );
    case "degraded":
      return (
        <Frame focus={state.focus} lens={null}>
          <p className="state degraded">
            Degraded: {state.reason}. Showing the raw envelope.
          </p>
          <pre className="raw">{JSON.stringify(state.raw, null, 2)}</pre>
        </Frame>
      );
    case "ready":
      return (
        <Frame focus={state.view.focus} lens={state.view.lens}>
          {payloadFor(state.view)}
        </Frame>
      );
  }
};

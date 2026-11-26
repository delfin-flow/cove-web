// The offer page — Cove's chat surface, presented.
//
// This is a *landing page*, not the application: no rail, no top bar, no status
// bar, no workspace chrome. The page states what the thing is and puts the real
// `ChatWidget` on it, running on the in-browser engine. Everything the widget
// renders comes through `useEngineSession` — the same hook the desktop window
// uses, over the browser core instead of the Rust one.
//
// The page is also the **host** of this surface's capabilities: it declares two
// slots, installs skills as context notes, and answers the widget's
// `capability-call` intents by validating, performing and journalling them
// (`docs/pwa-capabilities.md`). The widget never executes; this page never
// re-implements the widget.
//
// Honesty rules for this page: the model is tiny, nothing leaves the tab except
// the weight download, and no capability is implied that this page lacks (files,
// tools, the Office are absent — and the widget shows no affordance for them).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { createClient, type CoveClient, type ContextItem } from "../src/client";
import type { CapabilityRequest } from "../src/engine/capability";
import { contextItemKey } from "../src/engine/context";
import { useEngineSession } from "../src/engine/useEngineSession";
import { ChatWidget, type CapabilityOutcome } from "../src/views/ChatWidget";
import { type BrowserRuntime, type BrowserTransport } from "../src/browser";
import {
  EMPTY_FORM,
  clipboardContext,
  formContext,
  locationContext,
  readClipboard,
  SEEDED_TRANSCRIPTS,
  type Coordinates,
  type FormValues,
} from "./fixtures";
import { SampleForm } from "./SampleForm";
import { ModelPanel } from "./ShowcaseChrome";
import { SkillsPanel } from "./SkillsPanel";
import { ResourcesPanel } from "./ResourcesPanel";
import { InitialContextPanel, readInitialContext } from "./InitialContextPanel";
import { WorkspacePanel, type Workspace } from "./WorkspacePanel";
import {
  createSlotRegistry,
  decideCapability,
  grantFor,
  grantStatesFor,
  spendGrant,
  type CapabilityGrant,
} from "./capabilities";

import { skills, type Skill } from "./skills";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

/** Only the click's gesture can ask; a model call never can. */
const readLocation = (): Promise<Coordinates> =>
  new Promise<Coordinates>((resolve, reject) => {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      reject(new Error("This browser has no geolocation to ask for."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        }),
      (error) => {
        const reason =
          error.code === error.PERMISSION_DENIED
            ? "Location permission was denied — nothing was added."
            : error.code === error.POSITION_UNAVAILABLE
              ? "The browser could not determine a location — nothing was added."
              : "The location request timed out — nothing was added.";
        reject(new Error(reason));
      },
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 60_000 },
    );
  });

export const Offer = ({ transport }: { readonly transport: BrowserTransport }) => {
  const client: CoveClient = useMemo(() => createClient(transport, ""), [transport]);
  const chat = useEngineSession(client);

  // One focus at a time: the page dims everything except the region that matters
  // (the model control, the form, the chat or the skills panel).
  type Focus = "model" | "form" | "chat" | "skills" | null;
  const [focus, setFocus] = useState<Focus>(null);
  const focusTimer = useRef<number | undefined>(undefined);
  const showFocus = useCallback((scope: Exclude<Focus, null>, ms = 2400) => {
    setFocus(scope);
    window.clearTimeout(focusTimer.current);
    focusTimer.current = window.setTimeout(() => setFocus(null), ms);
  }, []);
  const [expanded, setExpanded] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  type ResourceState = "none" | "granted";
  type PaymentState = "none" | "available" | "spent";
  const STORE = "cove.pwa.grants";
  const readStore = (): {
    location: ResourceState;
    clipboard: ResourceState;
    payment: PaymentState;
  } => {
    const fallback = { location: "none" as ResourceState, clipboard: "none" as ResourceState, payment: "none" as PaymentState };
    try {
      const raw = localStorage.getItem(STORE);
      return raw === null ? fallback : { ...fallback, ...(JSON.parse(raw) as object) };
    } catch {
      return fallback;
    }
  };
  const [resources, setResources] = useState(readStore);
  const [initial, setInitial] = useState(readInitialContext);
  // The initial context follows its own switch and text; the page only persists it.
  useEffect(() => {
    try {
      localStorage.setItem("cove.pwa.initial", JSON.stringify(initial));
    } catch {
      // A blocked storage costs the memory, not the text.
    }
  }, [initial]);

  // A guideline narrows the chat: it is context, attached once when picked.
  const addWorkspace = (picked: Workspace): void => {
    chat.attach({
      kind: "note",
      text: `Workspace: ${picked.name}\n${picked.purpose}\n\n${picked.guidelines
        .map((line) => `- ${line}`)
        .join("\n")}`,
    });
  };

  const rememberResource = (next: typeof resources): void => {
    setResources(next);
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
    } catch {
      // A blocked storage only costs the memory, never the grant.
    }
  };

  // A temporal research session: its own transcript, its own model calls, no
  // skills, no resources. It overlaps the chat and returns one item when done.
  interface ResearchTurn {
    readonly role: "user" | "assistant";
    readonly text: string;
  }
  const [research, setResearch] = useState<{
    readonly subject: string;
    readonly turns: readonly ResearchTurn[];
  } | null>(null);
  const [researchDraft, setResearchDraft] = useState("");
  const [researchTop, setResearchTop] = useState(40);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [researchBusy, setResearchBusy] = useState(false);

  const askResearch = (turns: readonly ResearchTurn[]): void => {
    setResearchBusy(true);
    void transport.runtime
      .generate(
        [
          {
            role: "system",
            content:
              "You are exploring one idea briefly during a research session. Answer in two or three short sentences.",
          },
          ...turns.map((turn) => ({ role: turn.role, content: turn.text })),
        ],
        (delta) => {
          setResearch((current) =>
            current === null
              ? current
              : {
                  ...current,
                  turns: current.turns.map((turn, index) =>
                    index === current.turns.length - 1 && turn.role === "assistant"
                      ? { ...turn, text: turn.text + delta }
                      : turn,
                  ),
                },
          );
        },
        160,
      )
      .catch(() => undefined)
      .finally(() => setResearchBusy(false));
  };

  // The overlay starts below the chat's own title row, whatever its height is.
  const startResearch = (subject: string): void => {
    const frame = frameRef.current;
    const bar = frame?.querySelector(".chat-title-bar");
    if (frame !== null && frame !== undefined && bar instanceof HTMLElement) {
      // Measured against the frame itself, so the overlay starts exactly at the
      // bottom of the chat's own title row whatever the padding is.
      setResearchTop(bar.getBoundingClientRect().bottom - frame.getBoundingClientRect().top);
    }
    setResearch({ subject, turns: [{ role: "user", text: subject }, { role: "assistant", text: "" }] });
    askResearch([{ role: "user", text: `Brainstorm: ${subject}` }]);
  };

  const sendResearch = (event: React.FormEvent): void => {
    event.preventDefault();
    const text = researchDraft.trim();
    if (text.length === 0 || research === null) return;
    const turns: ResearchTurn[] = [...research.turns, { role: "user", text }, { role: "assistant", text: "" }];
    setResearch({ ...research, turns });
    setResearchDraft("");
    askResearch([...research.turns, { role: "user", text }]);
  };

  /** Done: the research comes back as one `research` item in the current chat. */
  const finishResearch = (): void => {
    if (research === null) return;
    const notes = research.turns
      .filter((turn) => turn.text.trim().length > 0)
      .map((turn) => `${turn.role === "user" ? "ask" : "note"}: ${turn.text.trim()}`)
      .join("\n");
    chat.attach({
      kind: "research",
      text: `${research.subject}\n\n${notes}`,
    });
    // A finished research is a session of its own: it appears in the picker.
    transport.recordSession(
      `research · ${research.subject}`,
      research.turns
        .filter((turn) => turn.text.trim().length > 0)
        .map((turn) => ({ role: turn.role, content: turn.text })),
    );
    void chat.refreshSessions();
    setResearch(null);
    setResearchDraft("");
  };
  const [charged, setCharged] = useState<number | null>(null);

  // Escape returns the expanded chat to its column, like any overlay.
  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);
  const [installed, setInstalled] = useState(false);
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null);

  useEffect(() => transport.runtime.onModelAttention(() => showFocus("model")), [transport, showFocus]);

  useEffect(() => {
    if (!initial.enabled) return;
    if (chat.state.messages.length > 0) return;
    const already = chat.state.attachments.some(
      (attachment) => attachment.item.kind === "note" && attachment.item.text === initial.text,
    );
    if (already) return;
    chat.attach({ kind: "note", text: initial.text });
  }, [initial.enabled, initial.text, chat]);

  // The page's declared slots — the model's only addresses.
  const slots = useRef(createSlotRegistry()).current;

  const [form, setForm] = useState<FormValues>(EMPTY_FORM);
  const [formSaved, setFormSaved] = useState<string | null>(null);
  const [grants, setGrants] = useState<readonly CapabilityGrant[]>([]);
  const [results, setResults] = useState<Record<string, CapabilityOutcome>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [skillError, setSkillError] = useState<string | null>(null);
  // A capability call is answered from the committed grants, never from a
  // closure captured before this render.
  const grantsRef = useRef(grants);
  grantsRef.current = grants;

  // Installability is offered by the browser; the page only surfaces it.
  useEffect(() => {
    const onPrompt = (event: Event): void => {
      event.preventDefault();
      setPrompt(event as InstallPromptEvent);
    };
    const onInstalled = (): void => {
      setInstalled(true);
      setPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  /**
   * Installing a skill is one click, and that click is the whole grant: its text
   * joins the context as a `note`, the context it declares is attached beside
   * it, and one one-shot capability mandate is created.
   */
  /**
   * Run a skill: its instruction goes into the conversation as the owner's
   * message — a skill is a command, not something added to the context. What it
   * needs to *know* (form values, the location) is attached as context, and one
   * mandate is created for the slot it may fill.
   */
  const runSkill = async (skill: Skill): Promise<void> => {
    setSkillError(null);
    setBusy(skill.id);
    try {
      const at = new Date();
      const items: ContextItem[] = [];
      if (skill.contexts.includes("form")) items.push(formContext(form, at));
      if (skill.contexts.includes("location")) {
        // The browser asks here — from the click, not from a model call.
        items.push(locationContext(await readLocation(), at));
      }
      for (const item of items) chat.attach(item);
      const capability = skill.capabilities[0];
      if (capability !== undefined) {
        const key =
          items.length > 0 ? contextItemKey(items[0] as ContextItem) : `skill:${skill.id}:${at.getTime()}`;
        setGrants((current) => [...current, grantFor(skill.name, capability, skill.slots, key)]);
      }
      chat.send(skill.instructions.trim());
    } catch (cause) {
      setSkillError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  /** The payment mandate: one charge, spent on use, granted from this click. */
  const grantPayment = (): void => {
    setPaymentOpen(false);
    const key = `payment:${Date.now()}`;
    setGrants((current) => [
      ...current,
      grantFor("Payment mandate", "payment.charge", [], key),
    ]);
    rememberResource({ ...resources, payment: "available" });
    setSkillError(null);
  };

  /**
   * Summarise another conversation into this one. The page owns the transcripts
   * the browser core keeps (names only), so it attaches the picked one and asks
   * the model for a summary; the source stays recorded as a `chat` item.
   */
  const summariseSession = async (path: string, name: string): Promise<void> => {
    const transcript = SEEDED_TRANSCRIPTS[path];
    const at = new Date();
    if (transcript !== undefined) {
      chat.attach({ kind: "note", text: `Conversation "${name}" (read at ${at.toISOString()})

${transcript}` });
    }
    chat.attach({ kind: "chat", text: `${name} — summarised into this chat` });
    chat.send(
      `Summarise the conversation "${name}" attached as context in at most five short lines: ` +
        "what was asked, what was answered, and anything left open. Use only that conversation.",
    );
    if (transcript !== undefined) {
      transport.recordSession(`summary · ${name}`, [
        { role: "user", content: `Conversation "${name}"\n\n${transcript}` },
      ]);
      void chat.refreshSessions();
    }
  };

  /** A browser resource the owner hands over: the value becomes context. */
  const grantResource = async (kind: "location" | "clipboard"): Promise<void> => {
    setSkillError(null);
    setBusy(kind);
    try {
      const at = new Date();
      const item =
        kind === "location"
          ? locationContext(await readLocation(), at)
          : clipboardContext(await readClipboard(), at);
      // A browser resource is a *permanent* permission: its value becomes
      // context and nothing is spent. Only a payment is a one-use mandate.
      chat.attach(item);
      rememberResource({ ...resources, [kind]: "granted" });
    } catch (cause) {
      setSkillError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const handleCapabilityCall = useCallback(
    (request: CapabilityRequest) => {
      const decision = decideCapability({
        request,
        grants: grantsRef.current,
        slots: slots.ids(),
      });
      if (decision.ok && decision.slot !== null) {
        slots.apply(decision.slot, decision.args);
        showFocus("form");
      }
      if (decision.ok && request.call === "form.fill") {
        const values = request.args.values as Record<string, unknown> | undefined;
        if (values !== undefined) {
          setForm((current) => ({
            client: typeof values["form-client"] === "string" ? values["form-client"] : current.client,
            task: typeof values["form-task"] === "string" ? values["form-task"] : current.task,
            due: typeof values["form-due"] === "string" ? values["form-due"] : current.due,
          }));
        }
        showFocus("form");
      }
      if (request.call === "payment.charge" && decision.grant !== null) {
        // The mandate is spent whether the charge succeeded or not.
        rememberResource({ ...resources, payment: "spent" });
      }
      if (decision.ok && request.call === "payment.charge") {
        const amount = typeof request.args.amount === "number" ? request.args.amount : 0;
        setCharged(amount);
        showFocus("skills", 4000);
      }
      if (decision.ok && request.call === "clipboard.write") {
        const text = typeof request.args.text === "string" ? request.args.text : "";
        void navigator.clipboard?.writeText(text).catch(() => undefined);
        showFocus("chat");
      }
      if (!decision.ok) {
        // A refusal is the model asking for a permission it does not have: the
        // answer stays in the chat, and the page points at where to grant it.
        showFocus("skills", 4000);
      }
      if (decision.grant !== null) {
        const key = decision.grant.key;
        setGrants((current) =>
          current.map((grant) => (grant.key === key ? spendGrant(grant) : grant)),
        );
      }
      setResults((current) => ({
        ...current,
        [request.id]: decision.ok
          ? { status: "done" }
          : { status: "failed", reason: decision.reason ?? "refused" },
      }));
    },
    [slots, showFocus, setGrants, setResults],
  );

  const grantStates = useMemo(() => grantStatesFor(grants), [grants]);

  return (
    <div className="offer">
      <div
        className={`pwa-curtain${focus !== null || expanded ? " is-on" : ""}`}
        aria-hidden="true"
      />
      <div className="offer-construction">
        <strong>Under construction</strong>
        <span>This is a work-in-progress demo of the Cove interface.</span>
      </div>
      <header className="offer-head">
        <div className="offer-brand">
          <span className="offer-mark" aria-hidden="true">
            ◆
          </span>
          <span className="offer-name">Cove</span>
          <span className="offer-tag">local-first AI workbench</span>
        </div>
        <nav className="offer-nav" aria-label="Showcase">
          {prompt === null ? null : (
            <button
              type="button"
              className="offer-btn"
              onClick={() => {
                void prompt.prompt();
                setPrompt(null);
              }}
            >
              Install app
            </button>
          )}
          {installed ? <span className="offer-muted">Installed</span> : null}
        </nav>
      </header>

      <main className="offer-main">
        <section className={`offer-hero${focus === "form" ? " is-lit" : ""}`}>
          <h1>
            The chat surface is Cove's.
            <br />
            The model is anybody's.
          </h1>
          <p className="offer-lede">
            This page runs Cove's real chat widget on a small language model inside your tab. The
            session, the context ledger and the engine seam are the product; the model behind them
            is swappable — here a browser model, on your desktop a local or hosted one.
          </p>
          <InitialContextPanel state={initial} onChange={setInitial} />
          <SampleForm
            values={form}
            onChange={setForm}
            onSubmit={() => setFormSaved(new Date().toLocaleTimeString())}
            saved={formSaved}
            slots={slots}
          />
        </section>

        <section className="offer-stage" aria-label="Cove chat widget">
          <div
            ref={frameRef}
            className={`offer-frame${research === null ? "" : " is-researching"}${
              expanded ? " is-expanded" : ""
            }${
              focus === "form" || focus === "chat" || focus === "skills" ? " is-lit" : ""
            }`}
          >
            <button
              type="button"
              className="offer-expand"
              aria-pressed={expanded}
              aria-label={expanded ? "Return the chat to its column" : "Expand the chat"}
              title={expanded ? "Return the chat to its column" : "Expand the chat"}
              onClick={() => setExpanded((current) => !current)}
            >
              {expanded ? "⤡" : "⤢"}
            </button>
            {research === null ? null : (
              <section
                className="research-panel"
                aria-label="Temporal research session"
                style={{ top: researchTop }}
              >
                <header className="research-head">
                  <span className="research-title mono">research · {research.subject}</span>
                  <span className="research-actions">
                    <button
                      type="button"
                      className="pwa-button"
                      title="Discard this research — nothing is added to the chat"
                      onClick={() => setResearch(null)}
                    >
                      Cancel
                    </button>
                    <button type="button" className="pwa-button" onClick={finishResearch}>
                      Research done
                    </button>
                  </span>
                </header>
                <div className="research-body">
                  {research.turns.map((turn, index) => (
                    <p key={index} className={`research-turn is-${turn.role}`}>
                      {turn.text.length === 0 ? (turn.role === "assistant" ? "…" : turn.text) : turn.text}
                    </p>
                  ))}
                </div>
                <form className="composer research-composer" onSubmit={sendResearch}>
                  <textarea
                    aria-label="Research note"
                    value={researchDraft}
                    onChange={(event) => setResearchDraft(event.target.value)}
                    placeholder="Continue the research…"
                    rows={2}
                    disabled={researchBusy}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" || event.shiftKey) return;
                      if (event.nativeEvent.isComposing) return;
                      event.preventDefault();
                      if (researchDraft.trim().length > 0) sendResearch(event);
                    }}
                  />
                  <button
                    type="submit"
                    className="btn primary composer-send"
                    disabled={researchBusy || researchDraft.trim().length === 0}
                  >
                    Send
                  </button>
                </form>
              </section>
            )}
            <ChatWidget
              chat={chat}
              canAttachContext={false}
              canOpenDocuments={false}
              onSummariseSession={(path, name) => void summariseSession(path, name)}
              onStartResearch={startResearch}
              onCapabilityCall={handleCapabilityCall}
              capabilityResults={results}
              grantStates={grantStates}
              showModelControls={false}
              sessionStats="context"
            />
          </div>
        </section>

        <aside className="offer-side">
          <ModelPanel runtime={transport.runtime} attention={focus === "model"} />
          <WorkspacePanel onAdd={addWorkspace} />
          <div className={`offer-panels${focus === "skills" ? " is-lit" : ""}`}>
            {/* Resources first: what the model may use, then what it can run. */}
            <ResourcesPanel
              busy={busy}
              onGrantResource={(kind) => void grantResource(kind)}
              onPay={() => setPaymentOpen(true)}
              onRevokePayment={() => {
                setGrants((current) =>
                  current.filter((grant) => grant.capability !== "payment.charge"),
                );
                rememberResource({ ...resources, payment: "none" });
              }}
              charged={charged}
              states={resources}
              canLocate={typeof navigator !== "undefined" && "geolocation" in navigator}
              canClipboard={typeof navigator !== "undefined" && navigator.clipboard !== undefined}
            />
            {skillError === null ? null : (
              <p className="pwa-error" role="alert">
                {skillError}
              </p>
            )}
            <SkillsPanel skills={skills} busy={busy} onRun={(skill) => void runSkill(skill)} />
          </div>
          <section className="offer-card">
            <header className="pwa-panel-head">
              <span className="pwa-kicker">What the demo proves</span>
            </header>
            <div className="pwa-panel-body">
            <ul className="offer-list">
              <li>The interface is Cove's, not a vendor's.</li>
              <li>Context is explicit: what a prompt carried stays on the turn.</li>
              <li>The model acts only through a grant the owner clicked, once.</li>
              <li>The engine is a seam — swap the model, keep the surface.</li>
            </ul>
            </div>
          </section>
        </aside>
      </main>

      {paymentOpen ? (
        <div className="pwa-modal-scope" role="presentation" onMouseDown={() => setPaymentOpen(false)}>
          <section
            className="pwa-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Grant a payment mandate"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <header className="pwa-modal-head">
              <span className="pwa-kicker">Payment mandate</span>
              <button type="button" className="chat-modal-close" aria-label="Close" onClick={() => setPaymentOpen(false)}>
                ×
              </button>
            </header>
            <p className="pwa-muted">
              One charge, one use. The card below is a dummy — nothing leaves this page, and the
              mandate is spent whether the charge succeeds or fails.
            </p>
            <label className="pwa-field">
              <span>Card</span>
              <input value="4242 4242 4242 4242" readOnly />
            </label>
            <label className="pwa-field">
              <span>Expiry / CVC</span>
              <input value="12/29 · 123" readOnly />
            </label>
            <label className="pwa-field">
              <span>Amount</span>
              <input value="£420.00" readOnly />
            </label>
            <div className="pwa-modal-actions">
              <button type="button" className="pwa-button" onClick={() => setPaymentOpen(false)}>
                Cancel
              </button>
              <button type="button" className="pwa-button" onClick={grantPayment}>
                Allow one charge
              </button>
            </div>
          </section>
        </div>
      ) : null}

      <footer className="offer-foot">
        <div>
          <span className="offer-kicker">Open source</span>
          <p className="offer-muted">
            The chat widget is developed in the open as part of Cove. This page is its public,
            installable showcase; a dedicated repository link will appear here when the widget is
            published on its own.
          </p>
        </div>
        <div className="offer-foot-links">
          <a href="https://delfinflow.com">delfinflow.com</a>
          <span className="offer-muted">© DelfinFlow</span>
        </div>
      </footer>
    </div>
  );
};

export type { BrowserRuntime };

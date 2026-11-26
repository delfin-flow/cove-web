// The chat widget gallery — the design-decision surface for the primary panel.
//
// It renders the **real** `ChatWidget` at the width the shell gives it, one
// column per candidate taste. A design round adds 2–3 deltas here (a CSS skin
// scoped by `[data-variant]`, see `gallery.css`), they are compared side by
// side, and the winner is folded into `styles.css` — then the list is emptied
// again. The scaffold is throwaway by design.
//
// Dev only: `pnpm web:dev` → http://localhost:5173/gallery.html
// `?v=<id>,<id>` narrows the columns; `?theme=dark` switches the palette;
// `?w=wide` / `?w=full` relaxes the one-third preview width; `?fresh` shows the
// session before its first prompt.

import { createRoot } from "react-dom/client";
import { useMemo, useState } from "react";

import "../styles.css";
import "./gallery.css";
import type { ContextItem } from "../client";
import { reduceChatAction, type ChatAction, type ChatState } from "../engine/chat-state";
import type { EngineChat } from "../engine/useEngineSession";
import { ChatWidget } from "../views/ChatWidget";
import { galleryGlobalContext, galleryState } from "./fixtures";

interface Variant {
  readonly id: string;
  readonly name: string;
}

// The ledger was chosen (2026-11-02) and folded into the widget, so the gallery
// renders one column of it again. A design round adds candidates here.
const VARIANTS: readonly Variant[] = [];

const BASE: Variant = { id: "base", name: "Chat" };

const params = new URLSearchParams(window.location.search);

const selected = (): readonly Variant[] => {
  if (VARIANTS.length === 0) return [BASE];
  const wanted = params.get("v");
  if (wanted === null || wanted.length === 0) return VARIANTS;
  const ids = wanted.split(",");
  const picked = VARIANTS.filter((variant) => ids.includes(variant.id));
  return picked.length > 0 ? picked : VARIANTS;
};

const THEME = params.get("theme");

// `?fresh` empties the transcript, so the initial chip is still switchable and
// every context row below is a draft — the pre-first-prompt state.
const initialState = (): ChatState =>
  params.has("fresh")
    ? { ...galleryState, messages: [] }
    : galleryState;

/**
 * The gallery is live, not a picture: the fixture state runs through the real
 * reducer, so adding context, starting a research thread, sending a prompt or
 * toggling the initial block behaves exactly as in the app.
 */
const useGalleryChat = (): EngineChat => {
  const [state, setState] = useState<ChatState>(initialState);
  const dispatch = (action: ChatAction): void =>
    setState((current) => reduceChatAction(current, action));
  return useMemo(
    () => ({
      state,
      send: (text: string) => dispatch({ type: "user", text }),
      switchSession: (path: string) => dispatch({ type: "open-session", path }),
      setModel: () => undefined,
      setThinking: () => undefined,
      stop: () => undefined,
      attach: (item: ContextItem) => dispatch({ type: "attach", item }),
      detach: (id: string) => dispatch({ type: "detach", id }),
      toggleInitial: (key: string) => dispatch({ type: "toggle-initial", key }),
      announce: (text: string) => dispatch({ type: "announce", text }),
      notify: (text: string | null) => dispatch({ type: "notice", notice: text }),
      readDocument: async () => ({ ok: true as const, value: "Sample document." }),
      newChat: () => dispatch({ type: "clear-conversation" }),
      refreshSessions: async () => undefined,
      globalContext: galleryGlobalContext,
      reloadGlobal: async () => undefined,
    }),
    [state],
  );
};

const Gallery = () => {
  const variants = selected();
  const width = params.get("w");
  const chat = useGalleryChat();

  if (THEME !== null) document.documentElement.dataset.theme = THEME;

  return (
    <div className={`gallery${width === null ? "" : ` gallery--${width}`}`}>
      <div className="gallery-grid">
        {variants.map((variant) => (
          <section
            key={variant.id}
            className="gallery-column"
            data-variant={variant.id}
            aria-label={variant.name}
          >
            <div className="gallery-stage">
              <ChatWidget chat={chat} />
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};

const root = document.getElementById("gallery-root");
if (root !== null) createRoot(root).render(<Gallery />);

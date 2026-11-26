// The PWA entry: the **offer page** over the in-browser core.
//
// Not the application shell — a landing page that presents the chat widget
// itself (owner, 2026-11-18). The widget is the real component, mounted with
// `useEngineSession` over the browser transport, so what the page shows is what
// the desktop app renders.

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { registerTransport } from "../src/client";
import { createBrowserTransport } from "../src/browser";
import { Offer } from "./Offer";
import "../src/styles.css";
import "./pwa.css";

const transport = createBrowserTransport();
registerTransport(transport);

const root = document.getElementById("root");
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <Offer transport={transport} />
    </StrictMode>,
  );
}

// The shell is cached by the service worker after the first load. Registration
// is relative, so the app keeps working under `/cove/` as well as at the root.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const url = new URL("sw.js", window.location.href);
    void navigator.serviceWorker.register(url, { scope: "./" }).catch((cause: unknown) => {
      // An unregistered worker costs installability, never the app itself.
      console.warn("Cove PWA: service worker not registered", cause);
    });
  });
}

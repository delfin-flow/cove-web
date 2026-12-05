# cove-web

The web interface for **Cove** — a local AI assistant surface: chat, context ledger, session
journal and workspace shell in one window. This repository is the frontend only; it runs in two
ways:

- **PWA showcase** (`pwa/`) — a static, installable bundle with an in-browser model. No core
  process, no backend. Live demo: <https://delfinflow.com/cove/>.
- **App shell** (`src/`) — the same interface against a core over a typed protocol, through the
  transport seam in `src/client/`.

## What it is

The interface is the presentation layer: the chat widget, the context ledger, the session
journal and the workspace shell. It is engine-agnostic — every call goes through the transport
seam (`src/client/`), so the same UI runs against a local core, a hosted core, or the in-browser
subset. The core this interface talks to is a separate project; this repository is the surface,
not the engine.

The in-browser core is a **browser subset** (`src/browser/`), labelled as such: it implements only
the commands the demo needs and answers the typed `unsupported` error for the rest. Processes,
filesystem paths and change sets are absent, not faked.

## Run

```sh
pnpm install

# the PWA showcase (static bundle, in-browser model, no core)
pnpm build:pwa     # → dist-pwa/
pnpm preview:pwa

# the app shell against fixture data (no core, no engine)
pnpm dev -- --open "http://localhost:5173/?fixtures"
```

## License

[BSD-3-Clause](LICENSE)

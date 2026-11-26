// The browser core's contract parity (BROWSER SUBSET, S42).
//
// One scenario list, run against two transports: the in-page browser core
// (always) and the real Rust core over HTTP (when `COVE_CORE_URL` points at a
// running `cove headless`). The assertions are contract invariants — the typed
// shape and the semantics the shell relies on — not payload equality, because
// the two cores hold different workspaces by design.
//
// Run the Rust arm with:
//   COVE_CORE_URL=http://127.0.0.1:8765 pnpm --dir web test

import { describe, expect, it } from "vitest";

import { createClient, createHttpTransport, type CoveClient } from "../client";
import { createBrowserTransport } from "./transport";

const CORE_URL = import.meta.env.VITE_COVE_CORE_URL as string | undefined;

interface Contract {
  readonly name: string;
  readonly run: (client: CoveClient) => Promise<void>;
}

const widgets = (client: CoveClient) =>
  client.layout().then((result) => {
    expect(result.ok).toBe(true);
    if (!result.ok) return [];
    const flat: unknown[] = [];
    const walk = (node: unknown): void => {
      if (typeof node !== "object" || node === null) return;
      const record = node as Record<string, unknown>;
      if (Array.isArray(record.widgets)) flat.push(...record.widgets);
      if (Array.isArray(record.children)) {
        for (const child of record.children) walk((child as Record<string, unknown>).node);
      }
    };
    walk(result.value.layout);
    return flat;
  });

/** The contract every core must satisfy for the shell to render. */
const CONTRACT: readonly Contract[] = [
  {
    name: "config resolves a launchable composition",
    run: async (client) => {
      const result = await client.config();
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.layout.workspaces.length).toBeGreaterThan(0);
      expect(result.value.general.schema).toBe(1);
      expect(result.value.general.defaults.appearance).toMatch(/^(light|dark|system)$/);
    },
  },
  {
    name: "layout names a chat widget",
    run: async (client) => {
      const flat = await widgets(client);
      expect(flat.length).toBeGreaterThan(0);
      const ids = flat.map((widget) => (widget as { id?: string }).id);
      expect(ids).toContain("chat");
    },
  },
  {
    name: "workspaces describes every page, one active",
    run: async (client) => {
      const result = await client.workspaces();
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.length).toBeGreaterThan(0);
      expect(result.value.filter((workspace) => workspace.active).length).toBe(1);
      for (const workspace of result.value) expect(typeof workspace.focus).toBe("string");
    },
  },
  {
    name: "sessions and the chat directory answer",
    run: async (client) => {
      const sessions = await client.sessions(5);
      expect(sessions.ok).toBe(true);
      if (sessions.ok) expect(Array.isArray(sessions.value)).toBe(true);
      const dir = await client.chatDir();
      expect(dir.ok).toBe(true);
    },
  },
  {
    name: "status answers the read-model shape",
    run: async (client) => {
      const result = await client.status();
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(typeof result.value.office).toBe("string");
      expect(typeof result.value.plan_items).toBe("number");
    },
  },
  {
    name: "the review and activity lists are arrays",
    run: async (client) => {
      const changes = await client.changesList();
      expect(changes.ok).toBe(true);
      if (changes.ok) expect(Array.isArray(changes.value)).toBe(true);
      const log = await client.log();
      expect(log.ok).toBe(true);
      if (log.ok) expect(Array.isArray(log.value)).toBe(true);
    },
  },
];

describe("browser core contract", () => {
  for (const scenario of CONTRACT) {
    it(scenario.name, async () => {
      const transport = createBrowserTransport();
      const client = createClient(transport, "browser://cove");
      await scenario.run(client);
      transport.dispose();
    });
  }

  it("unsupported commands answer with the typed unsupported error", async () => {
    const transport = createBrowserTransport();
    const client = createClient(transport, "browser://cove");
    const result = await client.contextExplain();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe("unsupported");
    transport.dispose();
  });

  it("a prompt before the model is loaded gets an honest advisory, not a download", async () => {
    const transport = createBrowserTransport();
    const events: string[] = [];
    const subscription = await transport.subscribe("event", (event) => {
      events.push(event.event);
    });
    expect(subscription.ok).toBe(true);
    const started = await transport.piStart({});
    expect(started.ok).toBe(true);
    const sent = await transport.piPrompt("Hello", []);
    expect(sent.ok).toBe(true);
    expect(events).toEqual([
      "agent-start",
      "message-update",
      "message-end",
      "agent-settled",
    ]);
    transport.dispose();
  });
});

const rustAvailable = typeof CORE_URL === "string" && CORE_URL.length > 0;

describe.skipIf(!rustAvailable)("rust core contract (HTTP)", () => {
  for (const scenario of CONTRACT) {
    it(scenario.name, async () => {
      const transport = createHttpTransport(CORE_URL ?? "");
      const client = createClient(transport, "");
      await scenario.run(client);
    });
  }
});

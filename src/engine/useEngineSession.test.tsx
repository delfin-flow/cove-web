// The live-session hook (S33): the prompt goes through the core's typed path.
//
// The web may not build a prompt string: `send` must hand the items to
// `piPrompt` and never send a `{ type: "prompt" }` record through `piSend`.

import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type {
  ContextItem,
  CoveClient,
  EngineEvent,
  Transport,
} from "../client";
import { useEngineSession } from "./useEngineSession";

type Handler = (event: EngineEvent) => void;

const fakeClient = (savedModel: string | null = null): {
  readonly client: CoveClient;
  readonly transport: Transport & {
    readonly piStart: ReturnType<typeof vi.fn>;
    readonly piSend: ReturnType<typeof vi.fn>;
    readonly piPrompt: ReturnType<typeof vi.fn>;
    readonly piStop: ReturnType<typeof vi.fn>;
  };
} => {
  let handler: Handler | undefined;
  const transport = {
    kind: "tauri" as const,
    call: vi.fn(),
    subscribe: vi.fn(async (_topic: string, next: Handler) => {
      handler = next;
      return { ok: true as const, value: () => undefined };
    }),
    piStart: vi.fn(async () => ({ ok: true as const, value: undefined })),
    piSend: vi.fn(async (record: string) => {
      const parsed = JSON.parse(record) as { id?: string; type?: string };
      const data =
        parsed.type === "get_state"
          ? { sessionFile: "/data/cove/sessions/current.jsonl", sessionId: "current" }
          : parsed.type === "get_messages"
            ? { messages: [{ role: "user", content: "earlier" }] }
            : {};
      handler?.({
        event: "response",
        raw: null,
        id: parsed.id ?? null,
        command: parsed.type ?? null,
        success: true,
        data,
        error: null,
      });
      return { ok: true as const, value: undefined };
    }),
    piPrompt: vi.fn(async () => ({ ok: true as const, value: undefined })),
    piStop: vi.fn(async () => ({ ok: true as const, value: undefined })),
  };

  const client = {
    transport,
    officeRoot: "/office",
    engineSession: () => transport,
    subscribe: (topic: string, next: Handler) => transport.subscribe(topic, next),
    contextExplain: async () => ({
      ok: false as const,
      error: { kind: "core" as const, message: "no focus" },
    }),
    chatDir: async () => ({ ok: true as const, value: "/data/cove/chat" }),
    sessionsDir: async () => ({ ok: true as const, value: "/data/cove/sessions" }),
    config: async () => ({
      ok: true as const,
      value: {
        general: { providers: { engine: null, model: savedModel } },
      },
    }),
    setModelPreference: vi.fn(async () => ({ ok: true as const, value: {} })),
    sessions: async () => ({ ok: true as const, value: [] }),
    globalContext: async () => ({
      ok: true as const,
      value: { path: "/data/cove/context/global.md", text: "", bytes: 0, enabled: false },
    }),
    engineSessions: async () => ({ ok: true as const, value: [] }),
    ask: vi.fn(),
    askWithContext: vi.fn(),
    readText: async () => ({ ok: true as const, value: "" }),
  } as unknown as CoveClient;

  return { client, transport };
};

describe("useEngineSession — one assembly path (S33)", () => {
  it("sends a live prompt through the typed core assembly", async () => {
    const { client, transport } = fakeClient();
    const { result, unmount } = renderHook(() => useEngineSession(client));

    await waitFor(() => expect(result.current.state.connected).toBe(true));

    const item: ContextItem = {
      kind: "file",
      path: "/notes/brief.md",
      origin: "user-selected",
      trust_level: "untrusted",
    };

    act(() => result.current.attach(item));
    act(() => result.current.send("Summarise the brief"));

    // No global block is applied: the chat starts from nothing (2026-11-17).
    await waitFor(() =>
      expect(transport.piPrompt).toHaveBeenCalledWith("Summarise the brief", [item], false),
    );

    // No client-side prompt assembly: piSend only carries other RPC records.
    const promptRecords = transport.piSend.mock.calls
      .map(([record]) => JSON.parse(String(record)) as { type?: string })
      .filter((record) => record.type === "prompt");
    expect(promptRecords).toHaveLength(0);

    unmount();
  });

  it("applies no global context: the chat starts with no initial instructions", async () => {
    const { client, transport } = fakeClient();
    (client as unknown as { globalContext: () => Promise<unknown> }).globalContext = async () => ({
      ok: true as const,
      value: {
        path: "/data/cove/context/global.md",
        text: "Be concise.",
        bytes: 12,
        enabled: true,
      },
    });
    const { result, unmount } = renderHook(() => useEngineSession(client));

    await waitFor(() => expect(result.current.state.connected).toBe(true));
    expect(result.current.globalContext).toBeNull();

    act(() => result.current.send("first"));
    await waitFor(() =>
      expect(transport.piPrompt).toHaveBeenCalledWith("first", [], false),
    );

    act(() => result.current.send("second"));
    await waitFor(() =>
      expect(transport.piPrompt).toHaveBeenCalledWith("second", [], false),
    );

    unmount();
  });

  it("starts one session in the neutral chat folder with no engine context files", async () => {
    const { client, transport } = fakeClient();
    const { unmount } = renderHook(() => useEngineSession(client));

    await waitFor(() =>
      expect(transport.piStart).toHaveBeenCalledWith({
        cwd: "/data/cove/chat",
        model: null,
        remote: null,
        toolPolicy: { mode: "read-only" },
        loadContextFiles: false,
        sessionDir: "/data/cove/sessions",
      }),
    );

    unmount();
  });

  it("starts with the saved model preference", async () => {
    const { client, transport } = fakeClient("deepseek/deepseek-pro");
    const { unmount } = renderHook(() => useEngineSession(client));

    await waitFor(() =>
      expect(transport.piStart).toHaveBeenCalledWith(
        expect.objectContaining({ model: "deepseek/deepseek-pro" }),
      ),
    );

    unmount();
  });

  it("persists a model pick after the engine accepts it", async () => {
    const { client, transport } = fakeClient();
    const { result, unmount } = renderHook(() => useEngineSession(client));
    await waitFor(() => expect(result.current.state.connected).toBe(true));

    act(() => result.current.setModel({ id: "pro", provider: "deepseek" }));

    await waitFor(() =>
      expect(
        (client as unknown as { setModelPreference: ReturnType<typeof vi.fn> })
          .setModelPreference,
      ).toHaveBeenCalledWith("deepseek", "pro"),
    );
    expect(
      transport.piSend.mock.calls
        .map(([record]) => JSON.parse(String(record)) as { type?: string })
        .some((record) => record.type === "set_model"),
    ).toBe(true);

    unmount();
  });

  it("does not restart the session when the page changes", async () => {
    const { client, transport } = fakeClient();
    const { result, rerender, unmount } = renderHook(() => useEngineSession(client));

    await waitFor(() => expect(result.current.state.connected).toBe(true));
    expect(transport.piStart).toHaveBeenCalledTimes(1);

    // A page switch only re-renders the app; the hook's client is unchanged.
    rerender();
    expect(transport.piStart).toHaveBeenCalledTimes(1);

    unmount();
  });

  it("starts empty even when stored sessions exist — history is offered, not resumed", async () => {
    const { client, transport } = fakeClient();
    (client as unknown as { sessions: () => Promise<unknown> }).sessions = async () => ({
      ok: true as const,
      value: [
        {
          id: "older",
          path: "/data/cove/sessions/older.jsonl",
          timestamp: "2026-10-01T00:00:00Z",
          modified_ms: 10,
        },
      ],
    });
    const { result, unmount } = renderHook(() => useEngineSession(client));

    await waitFor(() => expect(result.current.state.connected).toBe(true));
    await waitFor(() => expect(result.current.state.sessions).toHaveLength(1));

    // Nothing was switched into the view…
    const switched = transport.piSend.mock.calls
      .map(([record]) => JSON.parse(String(record)) as { type?: string })
      .filter((record) => record.type === "switch_session");
    expect(switched).toHaveLength(0);
    expect(result.current.state.messages).toHaveLength(0);
    expect(transport.piStart).toHaveBeenCalledTimes(1);

    unmount();
  });

  it("starts a new chat in the same engine process and clears the view", async () => {
    const { client, transport } = fakeClient();
    const { result, unmount } = renderHook(() => useEngineSession(client));
    await waitFor(() => expect(result.current.state.connected).toBe(true));

    act(() => result.current.newChat());

    await waitFor(() =>
      expect(
        transport.piSend.mock.calls
          .map(([record]) => JSON.parse(String(record)) as { type?: string })
          .some((record) => record.type === "new_session"),
      ).toBe(true),
    );
    expect(transport.piStart).toHaveBeenCalledTimes(1);
    expect(result.current.state.messages).toHaveLength(0);

    unmount();
  });

  it("switches to a stored session and loads its transcript", async () => {
    const { client, transport } = fakeClient();
    const { result, unmount } = renderHook(() => useEngineSession(client));
    await waitFor(() => expect(result.current.state.connected).toBe(true));

    act(() => result.current.switchSession("/data/cove/sessions/chosen.jsonl"));

    await waitFor(() =>
      expect(
        transport.piSend.mock.calls
          .map(([record]) => JSON.parse(String(record)) as { type?: string; sessionPath?: string })
          .some(
            (record) =>
              record.type === "switch_session" &&
              record.sessionPath === "/data/cove/sessions/chosen.jsonl",
          ),
      ).toBe(true),
    );
    await waitFor(() => expect(result.current.state.messages).toHaveLength(1));

    unmount();
  });
});

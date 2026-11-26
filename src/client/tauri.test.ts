import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import { createTauriTransport } from "./tauri";

const invokeMock = vi.mocked(invoke);
const listenMock = vi.mocked(listen);

describe("TauriTransport", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    listenMock.mockReset();
  });

  it("calls the generic execute entry and unwraps the output", async () => {
    invokeMock.mockResolvedValue({ output: "text", data: "hi" });
    const result = await createTauriTransport().call("/inbox", {
      command: "read",
      file: "/inbox/a.md",
    });

    expect(invokeMock).toHaveBeenCalledWith("execute", {
      officeRoot: "/inbox",
      command: { command: "read", file: "/inbox/a.md" },
    });
    expect(result).toEqual({ ok: true, value: { output: "text", data: "hi" } });
  });

  it("turns a thrown IPC error into an error value", async () => {
    invokeMock.mockRejectedValue("cannot start pi");
    const result = await createTauriTransport().call("/inbox", { command: "status" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe("core");
  });

  it("subscribes to the pi event topic and unsubscribes", async () => {
    const unlisten = vi.fn();
    listenMock.mockResolvedValue(unlisten);
    const handler = vi.fn();

    const result = await createTauriTransport().subscribe("event", handler);

    expect(listenMock).toHaveBeenCalledWith("pi:event", expect.any(Function));
    expect(result.ok).toBe(true);
    if (result.ok) result.value();
    expect(unlisten).toHaveBeenCalled();
  });

  it("delivers the typed engine event payload unchanged", async () => {
    let emit: ((event: { payload: unknown }) => void) | undefined;
    listenMock.mockImplementation((async (
      _name: string,
      callback: (event: { payload: unknown }) => void,
    ) => {
      emit = callback;
      return vi.fn();
    }) as unknown as typeof listen);
    const handler = vi.fn();

    await createTauriTransport().subscribe("event", handler);
    emit?.({
      payload: {
        event: "message-update",
        raw: { type: "message_update" },
        event_type: "text_delta",
        delta: "hi",
      },
    });

    expect(handler).toHaveBeenCalledWith({
      event: "message-update",
      raw: { type: "message_update" },
      event_type: "text_delta",
      delta: "hi",
    });
  });

  it("exposes the engine-session capability", async () => {
    invokeMock.mockResolvedValue(undefined);
    const transport = createTauriTransport();
    const result = await transport.piSend('{"type":"prompt"}');
    expect(result.ok).toBe(true);
    expect(invokeMock).toHaveBeenCalledWith("pi_send", { record: '{"type":"prompt"}' });
  });
});

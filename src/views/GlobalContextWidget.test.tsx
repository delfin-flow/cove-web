import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { CoveClient } from "../client";
import { initialChatState } from "../engine/chat-state";
import type { EngineChat } from "../engine/useEngineSession";
import { GlobalContextWidget } from "./GlobalContextWidget";

const chat = (): EngineChat => ({
  state: initialChatState,
  send: vi.fn(),
  setModel: vi.fn(),
  setThinking: vi.fn(),
  stop: vi.fn(),
  attach: vi.fn(),
  detach: vi.fn(),
  announce: vi.fn(),
  readDocument: vi.fn(async () => ({ ok: true as const, value: "" })),
  reloadGlobal: vi.fn(async () => undefined),
  switchSession: vi.fn(),
  newChat: vi.fn(),
  refreshSessions: vi.fn(async () => undefined),
});

const client = (): CoveClient =>
  ({
    globalContext: vi.fn(async () => ({
      ok: true as const,
      value: { path: "/data/cove/context/global.md", text: "", bytes: 0, enabled: false },
    })),
    setGlobalContext: vi.fn(async (text: string) => ({
      ok: true as const,
      value: {
        path: "/data/cove/context/global.md",
        text,
        bytes: text.length,
        enabled: text.trim().length > 0,
      },
    })),
  }) as unknown as CoveClient;

describe("GlobalContextWidget", () => {
  it("seeds empty and saves the owner's instructions", async () => {
    const core = client();
    const engine = chat();
    render(<GlobalContextWidget client={core} chat={engine} />);

    const editor = await screen.findByLabelText("Global context text");
    expect(editor).toHaveValue("");
    fireEvent.change(editor, { target: { value: "Be concise.\nUse British spelling." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(core.setGlobalContext).toHaveBeenCalledWith("Be concise.\nUse British spelling."),
    );
    expect(engine.reloadGlobal).toHaveBeenCalled();
  });

  it("clears the file with an empty save", async () => {
    const core = client();
    render(<GlobalContextWidget client={core} chat={chat()} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(core.setGlobalContext).toHaveBeenCalledWith(""));
  });
});

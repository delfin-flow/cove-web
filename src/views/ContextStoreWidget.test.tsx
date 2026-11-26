import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { CoveClient, StoredContextItem } from "../client";
import { initialChatState } from "../engine/chat-state";
import type { EngineChat } from "../engine/useEngineSession";
import { ContextStoreWidget, toContextItem } from "./ContextStoreWidget";

const item: StoredContextItem = {
  id: "store_plan",
  title: "Plan excerpt",
  kind: "range",
  path: "/notes/plan.md",
  start: 10,
  end: 20,
  created: 1,
};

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
  switchSession: vi.fn(),
  newChat: vi.fn(),
  refreshSessions: vi.fn(async () => undefined),
});

const client = (): CoveClient =>
  ({
    contextStoreList: vi.fn(async () => ({ ok: true as const, value: [item] })),
    contextStoreAdd: vi.fn(async () => ({ ok: true as const, value: item })),
    contextStoreRemove: vi.fn(async () => ({ ok: true as const, value: [] })),
  }) as unknown as CoveClient;

describe("ContextStoreWidget", () => {
  it("lists stored items and attaches one on click", async () => {
    const engine = chat();
    render(<ContextStoreWidget client={client()} chat={engine} />);

    const attach = await screen.findByRole("button", { name: /^Plan excerpt/ });
    fireEvent.click(attach);

    expect(engine.attach).toHaveBeenCalledWith(
      toContextItem(item),
    );
    expect(toContextItem(item)).toMatchObject({
      kind: "range",
      path: "/notes/plan.md",
      start: 10,
      end: 20,
      origin: "user-selected",
      trust_level: "untrusted",
    });
  });

  it("adds a note through the core and refreshes the list", async () => {
    const core = client();
    render(<ContextStoreWidget client={core} chat={chat()} />);
    await screen.findByRole("button", { name: /^Plan excerpt/ });

    fireEvent.change(screen.getByLabelText("Store note text"), {
      target: { value: "budget is 3k" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add to store" }));

    await waitFor(() =>
      expect(core.contextStoreAdd).toHaveBeenCalledWith(
        expect.objectContaining({ kind: "note", text: "budget is 3k" }),
      ),
    );
  });

  it("removes one item", async () => {
    const core = client();
    render(<ContextStoreWidget client={core} chat={chat()} />);
    await screen.findByRole("button", { name: /^Plan excerpt/ });
    fireEvent.click(screen.getByRole("button", { name: "Remove Plan excerpt" }));
    await waitFor(() => expect(core.contextStoreRemove).toHaveBeenCalledWith("store_plan"));
  });
});

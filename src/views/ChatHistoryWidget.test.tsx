import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { initialChatState } from "../engine/chat-state";
import type { EngineChat } from "../engine/useEngineSession";
import { ChatHistoryWidget } from "./ChatHistoryWidget";

const chat = (overrides: Partial<EngineChat> = {}): EngineChat => ({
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
  ...overrides,
});

describe("ChatHistoryWidget — the global session store", () => {
  it("shows the empty state", () => {
    render(<ChatHistoryWidget chat={chat()} />);
    expect(screen.getByRole("region", { name: "Chat history" })).toHaveTextContent(
      "No chats yet.",
    );
  });

  it("lists sessions newest first and marks the current one", () => {
    const sessions = [
      {
        id: "new",
        path: "/data/cove/sessions/new.jsonl",
        name: "Build the history",
        timestamp: "2026-10-30T10:00:00Z",
        modified_ms: 20,
      },
      {
        id: "old",
        path: "/data/cove/sessions/old.jsonl",
        timestamp: "2026-10-29T10:00:00Z",
        modified_ms: 10,
      },
    ];
    render(
      <ChatHistoryWidget
        chat={chat({
          state: {
            ...initialChatState,
            sessions,
            session: { file: "/data/cove/sessions/new.jsonl", id: "new" },
          },
        })}
      />,
    );
    const rows = screen.getAllByRole("button", { name: /Build the history|Chat 2026-10-29/ });
    expect(rows[0]).toHaveTextContent("Build the history");
    expect(rows[1]).toHaveTextContent("Chat 2026-10-29");
    expect(screen.getByText("current")).toBeInTheDocument();
  });

  it("resumes a stored chat when its row is clicked", () => {
    const switchSession = vi.fn();
    const sessions = [
      {
        id: "old",
        path: "/data/cove/sessions/old.jsonl",
        name: "Older chat",
        timestamp: "2026-10-29T10:00:00Z",
        modified_ms: 10,
      },
    ];
    render(
      <ChatHistoryWidget
        chat={chat({
          switchSession,
          state: { ...initialChatState, sessions },
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Older chat/ }));
    expect(switchSession).toHaveBeenCalledWith("/data/cove/sessions/old.jsonl");
  });

  it("starts a new chat from the header action", () => {
    const newChat = vi.fn();
    render(<ChatHistoryWidget chat={chat({ newChat })} />);
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(newChat).toHaveBeenCalled();
  });
});

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { initialChatState, type ChatState } from "../engine/chat-state";
import { contextItemKey } from "../engine/context";
import type { EngineChat } from "../engine/useEngineSession";
import { ChatWidget } from "./ChatWidget";

const state = (overrides: Partial<ChatState>): ChatState => ({
  ...initialChatState,
  ...overrides,
});

const chat = (overrides: Partial<ChatState> = {}): EngineChat => ({
  state: state(overrides),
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


/** The ledger is collapsed by default; open it before reading its rows. */
const openLedger = (): void => {
  const toggle = screen.getByRole("button", { name: /^Context/ });
  if (toggle.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
};

describe("ChatWidget — the engine session renderer", () => {
  it("renders the conversation, collapsible thinking and tool calls", () => {
    render(
      <ChatWidget
        chat={chat({
          messages: [
            { id: "u1", role: "user", text: "Read the package.json", thinking: "", tools: [], streaming: false },
            {
              id: "a1",
              role: "assistant",
              text: "The package is cove.",
              thinking: "I should read the file first.",
              streaming: false,
              tools: [
                {
                  id: "t1",
                  name: "read",
                  args: { path: "web/package.json" },
                  status: "done",
                  partial: null,
                  result: "ok",
                  output: "",
                },
              ],
            },
          ],
        })}
       
      />,
    );
    // Paths inside the text are buttons now, so match on the whole bubble.
    expect(screen.getByLabelText("Conversation")).toHaveTextContent("Read the package.json");
    expect(screen.getByText("The package is cove.")).toBeInTheDocument();
    // The work is hidden until asked for.
    expect(screen.queryByText("thinking")).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "show work" })[0] as HTMLElement);
    expect(screen.getByText("thinking")).toBeInTheDocument();
    expect(screen.getByText("read")).toBeInTheDocument();
    expect(screen.getByText("done")).toBeInTheDocument();
  });

  it("shows the model and thinking selectors and forwards changes", () => {
    const setModel = vi.fn();
    const setThinking = vi.fn();
    render(
      <ChatWidget
        chat={{
          ...chat({
            models: [
              { id: "flash", provider: "deepseek", name: "Flash" },
              { id: "pro", provider: "deepseek", name: "Pro" },
            ],
            model: { id: "flash", provider: "deepseek", name: "Flash" },
            thinkingLevel: "low",
            thinkingLevels: ["off", "low", "high"],
          }),
          setModel,
          setThinking,
        }}
       
      />,
    );
    // The shared Select: open the button, choose the option.
    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    fireEvent.mouseDown(screen.getByRole("option", { name: "Pro" }));
    expect(setModel).toHaveBeenCalledWith(expect.objectContaining({ id: "pro" }));

    fireEvent.click(screen.getByRole("button", { name: "Thinking level" }));
    fireEvent.mouseDown(screen.getByRole("option", { name: "high" }));
    expect(setThinking).toHaveBeenCalledWith("high");
  });

  it("shows the configured shortlist and reveals the rest behind the toggle", () => {
    render(
      <ChatWidget
        chat={chat({
          models: [
            { id: "flash", provider: "deepseek", name: "Flash" },
            { id: "pro", provider: "deepseek", name: "Pro" },
            { id: "qwen", provider: "lan", name: "Qwen" },
          ],
          model: { id: "flash", provider: "deepseek", name: "Flash" },
        })}
        models={{
          shortlist: [
            { id: "qwen", label: "Qwen" },
            { id: "flash", label: "Flash" },
          ],
          default: "qwen",
          effort: "low",
          purposes: { chat: {}, experts: {}, office: {}, research: {}, summary: {} },
        }}
      />,
    );
    // Only the shortlist is offered until the owner asks for the rest.
    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Qwen",
      "Flash",
    ]);
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "All models (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Qwen",
      "Flash",
      "Pro",
    ]);
  });

  it("cold-starts with an empty attachment list and no implicit workspace context", () => {
    render(<ChatWidget chat={chat()} />);
    openLedger();
    expect(screen.getByLabelText("Context")).toHaveTextContent(
      "Empty — add a path",
    );
    expect(screen.queryByText("Workspace")).not.toBeInTheDocument();
  });

  it("renders the accounting footer and the streaming indicator", () => {
    render(
      <ChatWidget
        chat={chat({
          streaming: true,
          model: { id: "flash", provider: "deepseek", name: "Flash" },
          thinkingLevel: "low",
          usage: {
            input: 10,
            output: 5,
            cache_read: 0,
            cache_write: 0,
            total_tokens: 15,
            cost_total: 0.25,
          },
          contextWindow: { tokens: 15, contextWindow: 1_000_000, percent: 1 },
        })}
       
      />,
    );
    expect(screen.getByText("15 tokens · $0.2500")).toBeInTheDocument();
    expect(screen.getByText("1% of 1000.0k")).toBeInTheDocument();
    expect(screen.getByText("Working…")).toBeInTheDocument();
  });

  it("degrades with an inline notice instead of crashing", () => {
    render(
      <ChatWidget
        chat={chat({
          notice:
            "Live engine streaming is unavailable on this transport — replies use the one-shot engine.",
        })}
       
      />,
    );
    expect(
      screen.getByText(/Live engine streaming is unavailable/),
    ).toBeInTheDocument();
  });
});

describe("ChatWidget — context chips carry no provenance badges (owner, 2026-11-02)", () => {
  it("renders a chip as label only — trust and origin stay model-side", () => {
    render(
      <ChatWidget
        chat={chat({
          attachments: [
            {
              id: "attach-0",
              item: {
                kind: "file",
                path: "/notes/brief.md",
                origin: "derived",
                trust_level: "untrusted",
              },
            },
          ],
        })}
      />,
    );
    openLedger();
    const row = screen.getByTitle("brief.md — sent with the next message");
    expect(row).toHaveTextContent("brief.md");
    expect(row).not.toHaveTextContent("untrusted");
    expect(row).not.toHaveTextContent("derived");
  });
});

describe("ChatWidget — explicit context and dropped notes (S32)", () => {
  it("adds a path without asking what kind of thing it is", () => {
    const attach = vi.fn();
    render(<ChatWidget chat={{ ...chat(), attach }} />);
    fireEvent.change(screen.getByLabelText("Context path or URL"), {
      target: { value: "/notes/budget.md" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(attach).toHaveBeenCalledWith({ kind: "file", path: "/notes/budget.md" });
  });

  it("takes a directory by its trailing slash and a remote URL as a path", () => {
    const attach = vi.fn();
    render(<ChatWidget chat={{ ...chat(), attach }} />);
    const field = screen.getByLabelText("Context path or URL");
    fireEvent.change(field, { target: { value: "/srv/data/" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(attach).toHaveBeenLastCalledWith({ kind: "dir", path: "/srv/data/" });

    fireEvent.change(screen.getByLabelText("Context path or URL"), {
      target: { value: "ssh://build@host/srv/notes" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(attach).toHaveBeenLastCalledWith({ kind: "file", path: "ssh://build@host/srv/notes" });
  });

  it("renders attachment chips and removes one", () => {
    const detach = vi.fn();
    render(
      <ChatWidget
        chat={{
          ...chat({
              attachments: [
              { id: "attach-0", item: { kind: "file", path: "/notes/brief.md" } },
            ],
          }),
          detach,
        }}
       
      />,
    );
    openLedger();
    expect(screen.getByLabelText("Context")).toHaveTextContent("brief.md");
    fireEvent.click(screen.getByRole("button", { name: "Remove brief.md" }));
    expect(detach).toHaveBeenCalledWith("attach-0");
  });

  it("shows the context a message was sent with on that message", () => {
    render(
      <ChatWidget
        chat={chat({
          messages: [
            {
              id: "user-0",
              role: "user",
              text: "use the budget",
              thinking: "",
              tools: [],
              streaming: false,
              context: [
                { id: "attach-0", item: { kind: "file", path: "/notes/budget.md" } },
              ],
            },
          ],
        })}
       
      />,
    );
    const sent = screen.getByLabelText("Context sent with this message");
    expect(sent).toHaveTextContent("budget.md");
    // Nothing is pending: the chip travelled with the turn and now reads as
    // committed context in the session map.
    openLedger();
    expect(screen.getByLabelText("Context")).toHaveTextContent("budget.md");
  });

  it("renders the session as one ledger: initial, sent turns, settings, drafts", () => {
    const toggleInitial = vi.fn();
    render(
      <ChatWidget
        chat={{
          ...chat({
            messages: [
              {
                id: "user-0",
                role: "user",
                text: "first",
                thinking: "",
                tools: [],
                streaming: false,
                context: [
                  { id: "attach-0", item: { kind: "file", path: "/notes/brief.md" } },
                ],
              },
              {
                id: "assistant-1",
                role: "assistant",
                text: "ok",
                thinking: "",
                tools: [],
                streaming: false,
              },
              {
                id: "user-2",
                role: "user",
                text: "second",
                thinking: "",
                tools: [],
                streaming: false,
                context: [{ id: "attach-1", item: { kind: "note", text: "budget is 3k" } }],
              },
            ],
            attachments: [{ id: "attach-9", item: { kind: "file", path: "/notes/fresh.md" } }],
            settings: [{ id: "setting-0", key: "model", value: "Pro", turn: 2 }],
          }),
          toggleInitial,
        }}
      />,
    );
    openLedger();
    const ledger = screen.getByLabelText("Context");
    expect(ledger).toHaveTextContent("turn 1");
    expect(ledger).toHaveTextContent("turn 2");
    expect(ledger).toHaveTextContent("model → Pro");
    expect(ledger).toHaveTextContent("draft");

    // The draft row is the only green one.
    const draftRow = screen
      .getByTitle("fresh.md — sent with the next message")
      .closest("li");
    expect(draftRow).toHaveClass("is-draft");
    expect(screen.getByTitle("brief.md — jump to the turn it was sent with").closest("li"))
      .toHaveClass("is-sent");
  });

  it("switches the initial context off before the first prompt", () => {
    const toggleInitial = vi.fn();
    render(
      <ChatWidget
        chat={{
          ...chat(),
          globalContext: {
            path: "/data/cove/global-context.md",
            text: "Owner: reads prose.",
            bytes: 20,
            enabled: true,
          },
          toggleInitial,
        }}
      />,
    );
    openLedger();
    const toggle = screen.getByRole("button", { name: "on" });
    fireEvent.click(toggle);
    expect(toggleInitial).toHaveBeenCalledWith(expect.stringContaining("global-context.md"));
  });

  it("jumps to the turn a context row belongs to", () => {
    render(
      <ChatWidget
        chat={chat({
          messages: [
            {
              id: "user-0",
              role: "user",
              text: "use the brief",
              thinking: "",
              tools: [],
              streaming: false,
              context: [
                { id: "attach-0", item: { kind: "file", path: "/notes/brief.md" } },
              ],
            },
          ],
        })}
      />,
    );
    openLedger();
    const row = screen.getByTitle("brief.md — jump to the turn it was sent with");
    expect(document.getElementById("chat-turn-1")).toBeInTheDocument();
    fireEvent.click(row);
    expect(document.getElementById("chat-turn-1")).toHaveClass("is-flash");
  });

  it("opens a document and turns a line selection into a range chip", async () => {
    const attach = vi.fn();
    const readDocument = vi.fn(async () => ({
      ok: true as const,
      value: "one\ntwo\nthree\nfour",
    }));
    render(
      <ChatWidget
        chat={{
          // A chip is the way into the viewer now: clicking it opens the
          // document for a line-range selection.
          ...chat({
            attachments: [{ id: "attach-0", item: { kind: "file", path: "/notes/plan.md" } }],
          }),
          attach,
          readDocument,
        }}
      />,
    );
    openLedger();
    fireEvent.click(screen.getByTitle("plan.md — sent with the next message"));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Line 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Line 4" }), { shiftKey: true });
    expect(screen.getByText("Lines 2–4")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add range" }));
    expect(attach).toHaveBeenCalledWith({
      kind: "range",
      path: "/notes/plan.md",
      start: 2,
      end: 4,
    });
  });
});

describe("ChatWidget — editing forks; undo is a new task, not a revert", () => {
  const conversation = (
    overrides: Parameters<typeof chat>[0] = {},
  ): EngineChat => {
    const base = chat({
      messages: [
        {
          id: "user-0",
          role: "user",
          text: "first question",
          thinking: "",
          tools: [],
          streaming: false,
        },
        {
          id: "assistant-1",
          role: "assistant",
          text: "applied it",
          thinking: "",
          streaming: false,
          tools: [
            {
              id: "t1",
              name: "write",
              args: { path: "/notes/a.md" },
              status: "done",
              partial: null,
              result: "ok",
              output: "",
            },
          ],
        },
        {
          id: "assistant-2",
          role: "assistant",
          text: "read only",
          thinking: "",
          streaming: false,
          tools: [
            {
              id: "t2",
              name: "read",
              args: { path: "/notes/a.md" },
              status: "done",
              partial: null,
              result: "ok",
              output: "",
            },
          ],
        },
      ],
      ...overrides,
    });
    return base;
  };

  it("offers Edit on a prompt and explains that it forks", () => {
    const notify = vi.fn();
    render(<ChatWidget chat={{ ...conversation(), notify }} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const editor = screen.getByLabelText("Edit the message");
    expect(editor).toHaveValue("first question");
    expect(screen.getByText(/forks as a branch/)).toBeInTheDocument();
    expect(screen.getByText(/auto-reverts 1 change/)).toBeInTheDocument();

    fireEvent.change(editor, { target: { value: "edited question" } });
    fireEvent.click(screen.getByRole("button", { name: "Fork from here" }));
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/Fork from turn 1/));
  });

  it("hides the work by default and reveals it per turn", () => {
    render(<ChatWidget chat={conversation()} />);
    // Two assistant turns carry work; both start as answer-only.
    expect(screen.queryByLabelText("Tool calls")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "show work" })).toHaveLength(2);
    expect(screen.getByText("applied it")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "show work" })[0] as HTMLElement);
    expect(screen.getAllByLabelText("Tool calls")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "answer only" })).toHaveLength(1);
  });

  it("offers the undo request only on a turn that wrote something", () => {
    render(<ChatWidget chat={conversation()} />);
    expect(screen.getAllByRole("button", { name: "Ask to undo" })).toHaveLength(1);
  });

  it("asks for a new task and says it is not a revert", () => {
    const send = vi.fn();
    render(<ChatWidget chat={{ ...conversation(), send }} />);
    fireEvent.click(screen.getByRole("button", { name: "Ask to undo" }));
    const confirm = screen.getByRole("group", { name: "Confirm undo request" });
    expect(confirm).toHaveTextContent(/new task/);
    expect(confirm).toHaveTextContent(/not a revert/);
    fireEvent.click(screen.getByRole("button", { name: "Ask the agent to undo" }));
    expect(send).toHaveBeenCalledWith(expect.stringMatching(/Undo the changes from turn 1/));
    expect(send).toHaveBeenCalledWith(expect.stringMatching(/write/));
  });
});

describe("ChatWidget — the title row", () => {
  it("offers a new chat next to the session picker", () => {
    const newChat = vi.fn();
    render(<ChatWidget chat={{ ...chat(), newChat }} />);
    expect(screen.getByRole("button", { name: "Chat session" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(newChat).toHaveBeenCalled();
  });
});

describe("ChatWidget — a tool call is a ledger row (2026-11-17)", () => {
  const withTool = (tool: Partial<Record<string, unknown>> = {}): EngineChat =>
    chat({
      messages: [
        {
          id: "a1",
          role: "assistant",
          text: "finished",
          thinking: "",
          streaming: false,
          tools: [
            {
              id: "t1",
              name: "bash",
              args: { command: "ls" },
              status: "done",
              partial: null,
              result: null,
              output: "",
              ...tool,
            } as never,
          ],
        },
      ],
    });

  const showWork = (): void => {
    fireEvent.click(screen.getByRole("button", { name: "show work" }));
  };

  it("keeps only the last three lines of a long output", () => {
    const output = Array.from({ length: 10 }, (_, index) => `line ${index + 1}`).join("\n");
    render(<ChatWidget chat={withTool({ output })} />);
    showWork();
    expect(screen.getByText(/line 10/)).toBeInTheDocument();
    expect(screen.getByText(/line 8/)).toBeInTheDocument();
    expect(screen.queryByText(/line 7/)).not.toBeInTheDocument();
    expect(screen.getByText("…")).toBeInTheDocument();
  });

  it("shows the result inline, not behind a disclosure", () => {
    render(<ChatWidget chat={withTool({ result: "2 entries" })} />);
    showWork();
    expect(screen.getByText("result")).toBeInTheDocument();
    expect(screen.getByText("2 entries")).toBeInTheDocument();
    // Nothing to expand: the result is a line.
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
  });

  it("carries the outcome on the row's surface, not as a badge", () => {
    render(<ChatWidget chat={withTool()} />);
    showWork();
    // The outcome is on the surface; the word survives for screen readers only.
    const row = document.querySelector(".chat-tool-done");
    expect(row).not.toBeNull();
    expect(row?.querySelector(".sr-only")).toHaveTextContent("done");

    const failed = withTool({ status: "error", output: "" });
    const { unmount } = render(<ChatWidget chat={failed} />);
    fireEvent.click(screen.getAllByRole("button", { name: "show work" }).at(-1) as HTMLElement);
    const failedRow = document.querySelector(".chat-tool-error");
    expect(failedRow).not.toBeNull();
    expect(screen.getByText("failed", { selector: ".sr-only" })).toBeInTheDocument();
    unmount();
  });
});

describe("ChatWidget — session accounting modes (2026-11-18)", () => {
  const state = (): EngineChat =>
    chat({
      usage: {
        input: 10,
        output: 5,
        cache_read: 0,
        cache_write: 0,
        total_tokens: 15,
        cost_total: 0.001,
      },
      contextWindow: { tokens: 100, contextWindow: 2048, percent: 5 },
    });

  it("reports only the context window when the engine is local", () => {
    render(<ChatWidget chat={state()} sessionStats="context" />);
    expect(screen.getByText("5% of 2.0k")).toBeInTheDocument();
    expect(screen.queryByText(/tokens ·/)).not.toBeInTheDocument();
  });

  it("reports tokens and cost by default", () => {
    render(<ChatWidget chat={state()} />);
    expect(screen.getByText(/15 tokens · \$0\.0010/)).toBeInTheDocument();
  });

  it("reports nothing when the host asks for neither", () => {
    render(<ChatWidget chat={state()} sessionStats="none" />);
    expect(screen.queryByText(/of 2\.0k/)).not.toBeInTheDocument();
    expect(screen.queryByText(/tokens ·/)).not.toBeInTheDocument();
  });
});

describe("ChatWidget — copying for reference (2026-11-17)", () => {
  it("offers Copy on a prompt and on an answer", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(
      <ChatWidget
        chat={chat({
          messages: [
            { id: "u1", role: "user", text: "ask", thinking: "", tools: [], streaming: false },
            { id: "a1", role: "assistant", text: "answer", thinking: "", tools: [], streaming: false },
          ],
        })}
      />,
    );
    const copies = screen.getAllByRole("button", { name: "Copy" });
    expect(copies).toHaveLength(2);
    fireEvent.click(copies[1] as HTMLElement);
    expect(writeText).toHaveBeenCalledWith("answer");
  });

  it("copies the whole conversation from the title row", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(
      <ChatWidget
        chat={chat({
          session: { file: "/s/office.jsonl", name: "office" },
          messages: [
            { id: "u1", role: "user", text: "ask", thinking: "", tools: [], streaming: false },
            { id: "a1", role: "assistant", text: "answer", thinking: "", tools: [], streaming: false },
          ],
        })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Copy chat" }));
    const copied = String((writeText.mock.calls[0] as unknown[])[0]);
    expect(copied).toContain("# Cove chat — office");
    expect(copied).toContain("## owner · turn 1");
    expect(copied).toContain("answer");
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
  });
});

describe("ChatWidget — capability blocks are intents, not actions (2026-11-18)", () => {
  const block = (payload: string): string => `<capability>${payload}</capability>`;

  const answer = (text: string) => ({
    id: "a1",
    role: "assistant" as const,
    text,
    thinking: "",
    tools: [],
    streaming: false,
  });

  const prompt = {
    id: "u1",
    role: "user" as const,
    text: "summarise the form",
    thinking: "",
    tools: [],
    streaming: false,
  };

  it("strips the block from the answer and reports the call exactly once", () => {
    const onCapabilityCall = vi.fn();
    render(
      <ChatWidget
        chat={chat({
          messages: [
            prompt,
            answer(
              `Three fields, one overdue.\n${block(
                '{"call":"ui.set_text","args":{"slot":"form-summary","text":"Three fields."}}',
              )}`,
            ),
          ],
        })}
        onCapabilityCall={onCapabilityCall}
        capabilityResults={{ "a1:0": { status: "done" } }}
      />,
    );
    // The prose survives; the JSON does not.
    expect(screen.getByLabelText("Conversation")).toHaveTextContent("Three fields, one overdue.");
    expect(screen.getByLabelText("Conversation")).not.toHaveTextContent("<capability>");
    // The row is the turn's action, with its outcome.
    const rows = screen.getByLabelText("Capability calls");
    expect(rows).toHaveTextContent("✓");
    expect(rows).toHaveTextContent("ui.set_text");
    expect(rows).toHaveTextContent("→ form-summary");
    expect(onCapabilityCall).toHaveBeenCalledTimes(1);
    expect(onCapabilityCall).toHaveBeenCalledWith({
      id: "a1:0",
      call: "ui.set_text",
      args: { slot: "form-summary", text: "Three fields." },
    });
  });

  it("renders a refused call as ✗ in place, with the host's reason", () => {
    render(
      <ChatWidget
        chat={chat({
          messages: [
            prompt,
            answer(
              block('{"call":"ui.set_text","args":{"slot":"not-a-slot","text":"x"}}'),
            ),
          ],
        })}
        capabilityResults={{
          "a1:0": { status: "failed", reason: 'slot "not-a-slot" is not declared by this page' },
        }}
      />,
    );
    const rows = screen.getByLabelText("Capability calls");
    expect(rows).toHaveTextContent("✗");
    expect(rows).toHaveTextContent("not declared by this page");
  });

  it("does not report a call that did not parse, and shows why", () => {
    const onCapabilityCall = vi.fn();
    render(
      <ChatWidget
        chat={chat({ messages: [prompt, answer(`${block("not json")}`)] })}
        onCapabilityCall={onCapabilityCall}
      />,
    );
    expect(onCapabilityCall).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Capability calls")).toHaveTextContent("not valid JSON");
  });

  it("greys a context row whose grant is spent, and keeps it", () => {
    const item = { kind: "note" as const, text: "Skill: Use the current location\n…" };
    render(
      <ChatWidget
        chat={chat({
          messages: [
            {
              ...prompt,
              context: [{ id: "attach-0", item }],
            },
            answer("ok"),
          ],
        })}
        grantStates={{ [contextItemKey(item)]: "spent" }}
      />,
    );
    openLedger();
    const row = screen.getByLabelText("Context").querySelector("li.is-spent");
    expect(row).not.toBeNull();
    expect(row).toHaveTextContent("spent");
  });
});

describe("ChatWidget — composer keys (2026-11-18)", () => {
  it("sends on Enter and keeps the modifiers for line breaks", () => {
    const send = vi.fn();
    render(<ChatWidget chat={{ ...chat(), send }} />);
    const composer = screen.getByLabelText("Message the agent");

    fireEvent.change(composer, { target: { value: "hello" } });
    fireEvent.keyDown(composer, { key: "Enter" });
    expect(send).toHaveBeenCalledWith("hello");

    send.mockClear();
    fireEvent.change(composer, { target: { value: "line one" } });
    fireEvent.keyDown(composer, { key: "Enter", ctrlKey: true });
    fireEvent.keyDown(composer, { key: "Enter", shiftKey: true });
    fireEvent.keyDown(composer, { key: "Enter", metaKey: true });
    expect(send).not.toHaveBeenCalled();
  });

  it("does not send while an IME candidate window is composing", () => {
    const send = vi.fn();
    render(<ChatWidget chat={{ ...chat(), send }} />);
    const composer = screen.getByLabelText("Message the agent");
    fireEvent.change(composer, { target: { value: "obsah" } });
    fireEvent.keyDown(composer, { key: "Enter", isComposing: true });
    expect(send).not.toHaveBeenCalled();
  });
});

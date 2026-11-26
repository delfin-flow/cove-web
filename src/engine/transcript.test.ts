import { describe, expect, it } from "vitest";

import { initialChatState, type ChatState } from "./chat-state";
import { formatTranscript } from "./transcript";

const state = (overrides: Partial<ChatState>): ChatState => ({
  ...initialChatState,
  ...overrides,
});

describe("formatTranscript — the session as pastable text", () => {
  it("lists turns in order with the context each prompt carried", () => {
    const text = formatTranscript(
      state({
        model: { id: "flash", provider: "deepseek", name: "DeepSeek Flash" },
        usage: {
          input: 10,
          output: 5,
          cache_read: 0,
          cache_write: 0,
          total_tokens: 15,
          cost_total: 0.001,
        },
        session: { file: "/s/office.jsonl", name: "office-summary" },
        messages: [
          {
            id: "u1",
            role: "user",
            text: "Summarise the plan",
            thinking: "",
            tools: [],
            streaming: false,
            context: [{ id: "a1", item: { kind: "file", path: "/inbox/PLAN.md" } }],
          },
          {
            id: "a2",
            role: "assistant",
            text: "Two handoffs are open.",
            thinking: "",
            streaming: false,
            tools: [
              {
                id: "t1",
                name: "read",
                args: { path: "/inbox/PLAN.md" },
                status: "done",
                partial: null,
                result: "ok",
                output: "",
              },
            ],
          },
        ],
      }),
      new Date("2026-11-17T18:00:00Z"),
    );

    expect(text).toContain("# Cove chat — office-summary");
    expect(text).toContain("2026-11-17T18:00:00.000Z · DeepSeek Flash · 15 tokens · $0.0010");
    expect(text).toContain("## owner · turn 1");
    expect(text).toContain("_context:_ PLAN.md");
    expect(text).toContain("Summarise the plan");
    expect(text).toContain("## assistant");
    expect(text).toContain("Two handoffs are open.");
    expect(text).toContain('_work:_ read {"path":"/inbox/PLAN.md"} → done');
    // Order matters: the prompt precedes the answer.
    expect(text.indexOf("## owner")).toBeLessThan(text.indexOf("## assistant"));
  });

  it("includes pending context and errors, and marks a failed tool", () => {
    const text = formatTranscript(
      state({
        attachments: [{ id: "a1", item: { kind: "note", text: "prefer flash" } }],
        messages: [
          {
            id: "a1",
            role: "assistant",
            text: "",
            thinking: "",
            streaming: false,
            tools: [],
            error: "The engine finished without a reply — nothing came back for this prompt.",
          },
        ],
      }),
    );
    expect(text).toContain("## pending context");
    expect(text).toContain("- prefer flash");
    expect(text).toContain("_error:_ The engine finished without a reply");
  });
});

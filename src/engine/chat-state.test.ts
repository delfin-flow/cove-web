import { describe, expect, it } from "vitest";

import type { EngineEvent } from "../client";
import {
  hydrateMessages,
  initialChatState,
  modelPickerOptions,
  reduceChatAction,
  reduceEngineEvent,
  reduceEngineEvents,
} from "./chat-state";

const update = (eventType: string, delta: string): EngineEvent => ({
  event: "message-update",
  raw: null,
  event_type: eventType,
  delta,
});

const response = (
  command: string,
  data: unknown,
  success = true,
): EngineEvent => ({
  event: "response",
  raw: null,
  id: "r1",
  command,
  success,
  data,
  error: success ? null : "boom",
});

describe("chat-state — the engine-event reducer", () => {
  it("streams text deltas into one assistant message", () => {
    const state = reduceEngineEvents(initialChatState, [
      { event: "agent-start", raw: null },
      update("text_delta", "Hel"),
      update("text_delta", "lo"),
      { event: "agent-settled", raw: null },
    ]);
    expect(state.streaming).toBe(false);
    expect(state.messages).toHaveLength(1);
    expect(state.messages[0]).toMatchObject({
      role: "assistant",
      text: "Hello",
      streaming: false,
    });
  });

  it("keeps thinking separate from the visible response", () => {
    const state = reduceEngineEvents(initialChatState, [
      update("thinking_delta", "hmm "),
      update("thinking_delta", "yes"),
      update("text_delta", "Answer"),
    ]);
    expect(state.messages[0]?.thinking).toBe("hmm yes");
    expect(state.messages[0]?.text).toBe("Answer");
  });

  it("tracks a tool call from start through end", () => {
    const state = reduceEngineEvents(initialChatState, [
      {
        event: "tool-start",
        raw: null,
        tool_call_id: "t1",
        tool_name: "read",
        args: { path: "x" },
      },
      {
        event: "tool-end",
        raw: null,
        tool_call_id: "t1",
        result: { content: "ok" },
        is_error: false,
      },
    ]);
    expect(state.messages[0]?.tools).toEqual([
      expect.objectContaining({
        id: "t1",
        name: "read",
        status: "done",
        args: { path: "x" },
        result: { content: "ok" },
      }),
    ]);
  });

  it("marks a failed tool run and appends streamed bash output", () => {
    const state = reduceEngineEvents(initialChatState, [
      { event: "tool-start", raw: null, tool_call_id: "b1", tool_name: "bash", args: {} },
      { event: "bash-update", raw: null, id: "b1", delta: "line one\n" },
      { event: "bash-update", raw: null, id: "b1", delta: "line two\n" },
      { event: "tool-end", raw: null, tool_call_id: "b1", result: "bad", is_error: true },
    ]);
    const tool = state.messages[0]?.tools[0];
    expect(tool?.output).toBe("line one\nline two\n");
    expect(tool?.status).toBe("error");
  });

  it("fills model, thinking levels and accounting from responses", () => {
    const state = reduceEngineEvents(initialChatState, [
      response("get_state", {
        model: { id: "flash", provider: "deepseek", name: "Flash" },
        thinkingLevel: "low",
        sessionFile: "/tmp/session.jsonl",
        sessionId: "s1",
        messageCount: 2,
      }),
      response("get_available_models", {
        models: [
          { id: "flash", provider: "deepseek", name: "Flash" },
          { id: "pro", provider: "deepseek", name: "Pro" },
        ],
      }),
      response("get_available_thinking_levels", { levels: ["off", "low", "high"] }),
      response("get_session_stats", {
        tokens: { input: 10, output: 5, cacheRead: 2, cacheWrite: 0, total: 17 },
        cost: 0.25,
        contextUsage: { tokens: 17, contextWindow: 1000, percent: 2 },
      }),
    ]);
    expect(state.model).toMatchObject({ id: "flash", provider: "deepseek" });
    expect(state.models).toHaveLength(2);
    expect(state.thinkingLevels).toEqual(["off", "low", "high"]);
    expect(state.thinkingLevel).toBe("low");
    expect(state.usage).toMatchObject({ total_tokens: 17, cost_total: 0.25 });
    expect(state.contextWindow).toMatchObject({ percent: 2 });
    expect(state.session?.id).toBe("s1");
  });

  it("hydrates a resumed session with tool results attached", () => {
    const messages = hydrateMessages({
      messages: [
        { role: "user", content: "Do the thing" },
        {
          role: "assistant",
          content: [
            { type: "thinking", thinking: "plan" },
            { type: "text", text: "Working" },
            { type: "toolCall", id: "t1", name: "read", arguments: { path: "a" } },
          ],
        },
        { role: "toolResult", toolCallId: "t1", content: [{ type: "text", text: "body" }], isError: false },
      ],
    });
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({ role: "user", text: "Do the thing" });
    expect(messages[1]?.thinking).toBe("plan");
    expect(messages[1]?.tools[0]).toMatchObject({ id: "t1", status: "done", result: "body" });
  });

  it("surfaces a failed command and a parser error as errors", () => {
    const failed = reduceEngineEvent(initialChatState, response("set_model", null, false));
    expect(failed.error).toBe("boom");
    const parsed = reduceEngineEvent(initialChatState, {
      event: "parse-error",
      raw: null,
      error: "bad record",
    });
    expect(parsed.error).toBe("bad record");
  });

  it("ends the session on exit and keeps the conversation", () => {
    const state = reduceEngineEvents(initialChatState, [
      { event: "agent-start", raw: null },
      update("text_delta", "Hi"),
      { event: "exit" },
    ]);
    expect(state.connected).toBe(false);
    expect(state.streaming).toBe(false);
    expect(state.messages[0]?.streaming).toBe(false);
    expect(state.notice).toMatch(/ended/);
  });

  it("adds a user message and a degraded fallback reply", () => {
    const withUser = reduceChatAction(initialChatState, { type: "user", text: "hi" });
    const withReply = reduceChatAction(withUser, { type: "fallback-reply", text: "hello" });
    expect(withReply.messages.map((m) => [m.role, m.text])).toEqual([
      ["user", "hi"],
      ["assistant", "hello"],
    ]);
  });

  it("attaches explicit context once, keeps it stable across removal, and announces", () => {
    const note = { kind: "note" as const, text: "budget is 3k" };
    const once = reduceChatAction(initialChatState, { type: "attach", item: note });
    const twice = reduceChatAction(once, { type: "attach", item: note });
    expect(twice.attachments).toHaveLength(1);

    const file = reduceChatAction(twice, {
      type: "attach",
      item: { kind: "file", path: "/a.md" },
    });
    expect(file.attachments.map((entry) => entry.id)).toEqual(["attach-0", "attach-1"]);
    const removed = reduceChatAction(file, { type: "detach", id: "attach-0" });
    expect(removed.attachments.map((entry) => entry.item.kind)).toEqual(["file"]);

    const announced = reduceChatAction(removed, { type: "announce", text: "which is it?" });
    expect(announced.messages.at(-1)).toMatchObject({
      role: "assistant",
      text: "which is it?",
      streaming: false,
    });
  });

  it("moves pending context onto the user message and clears the composer list", () => {
    const note = { kind: "note" as const, text: "budget is 3k" };
    const pending = reduceChatAction(initialChatState, { type: "attach", item: note });
    const sent = reduceChatAction(pending, { type: "user", text: "use the budget" });

    expect(sent.attachments).toEqual([]);
    expect(sent.messages.at(-1)).toMatchObject({ role: "user", text: "use the budget" });
    expect(sent.messages.at(-1)?.context?.map((entry) => entry.item.kind)).toEqual(["note"]);

    // The next message carries nothing unless context is attached again.
    const second = reduceChatAction(sent, { type: "user", text: "and then?" });
    expect(second.messages.at(-1)?.context).toBeUndefined();
  });

  it("only negotiates the initial context before the first prompt", () => {
    const key = "file:/data/cove/global-context.md";
    const off = reduceChatAction(initialChatState, { type: "toggle-initial", key });
    expect(off.disabledInitial).toEqual([key]);

    const backOn = reduceChatAction(off, { type: "toggle-initial", key });
    expect(backOn.disabledInitial).toEqual([]);

    // Once a prompt exists the starting set is a fact of the session.
    const sent = reduceChatAction(off, { type: "user", text: "hello" });
    const late = reduceChatAction(sent, { type: "toggle-initial", key });
    expect(late.disabledInitial).toEqual([key]);
    expect(late).toBe(sent);

    const cleared = reduceChatAction(sent, { type: "clear-conversation" });
    expect(cleared.disabledInitial).toEqual([]);
  });
});

describe("reduceChatAction — a silent run is recorded", () => {
  it("appends an explicit failure when the engine settles with no reply", () => {
    const running = reduceChatAction(initialChatState, { type: "user", text: "hello" });
    const settled = reduceChatAction(running, {
      type: "event",
      event: { event: "agent-settled", raw: null, id: null, command: null, success: true, data: null },
    } as never);
    const last = settled.messages.at(-1);
    expect(last?.role).toBe("assistant");
    expect(last?.error).toMatch(/without a reply/i);
  });

  it("does not invent a failure when the run produced a message", () => {
    const running = reduceChatAction(initialChatState, { type: "user", text: "hello" });
    const answered = reduceChatAction(running, {
      type: "event",
      event: {
        event: "message-update",
        event_type: "text_delta",
        delta: "hi",
        raw: null,
        id: null,
        command: null,
        success: true,
        data: null,
      },
    } as never);
    const settled = reduceChatAction(answered, {
      type: "event",
      event: { event: "agent-settled", raw: null, id: null, command: null, success: true, data: null },
    } as never);
    expect(settled.messages.at(-1)?.text).toBe("hi");
    expect(settled.messages.at(-1)?.error).toBeUndefined();
  });

  it("offers the shortlist first and the pool only behind the toggle", () => {
    const models = [
      { id: "flash", provider: "deepseek", name: "Flash" },
      { id: "pro", provider: "deepseek", name: "Pro" },
      { id: "qwen", provider: "lan", name: "Qwen" },
    ];
    const shortlisted = modelPickerOptions(models, ["qwen", "flash"], "flash", false);
    expect(shortlisted.options.map((option) => option.value)).toEqual(["qwen", "flash"]);
    expect(shortlisted.options.every((option) => option.preferred)).toBe(true);
    expect(shortlisted.hidden).toBe(1);

    const all = modelPickerOptions(models, ["qwen", "flash"], "flash", true);
    expect(all.options.map((option) => option.value)).toEqual(["qwen", "flash", "pro"]);
    expect(all.hidden).toBe(0);
  });

  it("keeps a model that left the configuration selectable while it is the current one", () => {
    const models = [{ id: "flash", provider: "deepseek", name: "Flash" }];
    const picker = modelPickerOptions(models, ["gone"], "old-model", false);
    expect(picker.options.map((option) => option.value)).toEqual(["old-model"]);
    expect(picker.options[0]?.preferred).toBe(false);
    expect(picker.hidden).toBe(1);
  });
});

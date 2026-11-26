// One representative conversation, served to every variant.
//
// Identical content is the point: if the variants differ, they differ in
// taste — density, rhythm, chrome — not in what they are showing.

import type { ChatState } from "../engine/chat-state";
import type { ContextItem } from "../client";

export const galleryState: ChatState = {
  connected: true,
  streaming: false,
  messages: [
    {
      id: "u1",
      role: "user",
      text: "Summarise what is still open in the office and tell me what to do next.",
      thinking: "",
      tools: [],
      streaming: false,
      context: [
        { id: "attach-0", item: { kind: "file", path: "/office/PLAN.md" } },
      ],
    },
    {
      id: "a1",
      role: "assistant",
      text:
        "Two handoffs are still open: the shell render (S29) and the chat history widget (S31).\n\n" +
        "The shell render is blocking everything else, so that is the next action. The history " +
        "widget can run in parallel — it touches nothing the shell does.",
      thinking: "",
      // A fanned-out analysis: two internal lanes over the same turn.
      threads: [
        {
          id: "lane-plan",
          label: "plan",
          text:
            "Read PLAN.md first, then the open handoffs. Both are cheap reads; " +
            "the queue is small enough to hold in context.",
        },
        {
          id: "lane-risk",
          label: "risk check",
          text:
            "The shell render blocks the history widget, so doing them in parallel would " +
            "produce two claims about the same layout. Recommend sequencing.",
        },
      ],
      streaming: false,
      tools: [
        {
          id: "t1",
          name: "read",
          args: { path: "/office/PLAN.md" },
          status: "done",
          partial: null,
          result: "ok",
          output: "",
        },
        {
          id: "t2",
          name: "bash",
          args: { command: "ls handoffs/open" },
          status: "done",
          partial: null,
          result: "2 entries",
          output: "2026-10-14-02-flash-cove-s29-shell-render.md\n2026-10-14-03-flash-cove-s31-history.md",
        },
        {
          id: "t3",
          name: "bash",
          args: { command: "du -sh handoffs/open" },
          status: "error",
          partial: null,
          result: { code: 1, message: "permission denied" },
          output: "du: cannot read directory 'handoffs/open/done'",
        },
      ],
    },
    {
      id: "u2",
      role: "user",
      text: "Which one would you start with, and why?",
      thinking: "",
      tools: [],
      streaming: false,
      context: [
        { id: "attach-0", item: { kind: "file", path: "/office/PLAN.md" } },
        { id: "attach-1", item: { kind: "note", text: "Prefer flash unless it stalls." } },
        {
          id: "attach-2",
          item: {
            kind: "chat",
            text: "office-planning — agreed to sequence S29 before S31",
          },
        },
      ],
    },
    {
      id: "a2",
      role: "assistant",
      text:
        "The shell render — the history widget has a place to land only once the shell renders " +
        "it. Everything else is waiting behind that.",
      thinking: "",
      tools: [],
      streaming: false,
    },
  ],
  models: [
    { id: "deepseek-flash", name: "DeepSeek Flash", provider: "deepseek" },
    { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", provider: "deepseek" },
  ],
  model: { id: "deepseek-flash", name: "DeepSeek Flash", provider: "deepseek" },
  thinkingLevel: "low",
  thinkingLevels: ["off", "low", "high"],
  usage: { input: 4210, output: 560, cache_read: 3100, cache_write: 0, total_tokens: 4770, cost_total: 0.0042 },
  contextWindow: { tokens: 4770, contextWindow: 128000, percent: 3.7 },
  session: { file: "/data/cove/sessions/office-summary.jsonl", name: "office-summary", messageCount: 4 },
  sessions: [
    { id: "s1", path: "/data/cove/sessions/office-summary.jsonl", name: "office-summary", modified_ms: 0 },
    { id: "s2", path: "/data/cove/sessions/cove-shell.jsonl", name: "cove-shell", modified_ms: 0 },
  ],
  settings: [
    { id: "setting-0", key: "thinking", value: "low", turn: 0 },
    { id: "setting-1", key: "model", value: "DeepSeek V4 Pro", turn: 2 },
  ],
  attachments: [
    // One freshly added chip, waiting for Send — the "fresh" colour.
    { id: "attach-7", item: { kind: "file", path: "/office/docs/design.md" } as ContextItem },
  ],
  attachSeq: 8,
  disabledInitial: [],
  notice: null,
  error: null,
  lastStderr: null,
};

/** The global block the fixture session was provisioned with. */
export const galleryGlobalContext = {
  path: "/data/cove/global-context.md",
  text: "Owner: reads prose, dislikes chrome noise, wants the queue visible.",
  bytes: 76,
  enabled: true,
};

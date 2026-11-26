// A session as text, for the clipboard.
//
// The reason this exists: the owner needs to paste a conversation somewhere
// else (a chat with another agent, a bug report, a note) without retyping it.
// So the format is plain markdown, ordered, and complete enough to be
// investigated: who said what, which context each prompt carried, and what the
// agent ran.
//
// Pure: ChatState in, string out.

import type { ChatMessage, ChatState } from "./chat-state";
import { parseCapabilityAnswer } from "./capability";
import { contextItemLabel } from "./context";

const usageLine = (state: ChatState): string => {
  const parts: string[] = [];
  if (state.model !== null) parts.push(state.model.name ?? state.model.id);
  if (state.thinkingLevel !== null) parts.push(`thinking ${state.thinkingLevel}`);
  if (state.usage !== null) parts.push(`${state.usage.total_tokens} tokens`);
  if (state.usage !== null) parts.push(`$${state.usage.cost_total.toFixed(4)}`);
  return parts.join(" · ");
};

/** The work a turn did, on one line — tool, its arguments, its result. */
const workLine = (message: ChatMessage): string | null => {
  if (message.tools.length === 0) return null;
  const parts = message.tools.map((tool) => {
    const args = tool.args === null || tool.args === undefined ? "" : JSON.stringify(tool.args);
    const outcome = tool.status === "error" ? "failed" : tool.status;
    return `${tool.name} ${args.length > 80 ? `${args.slice(0, 79)}…` : args} → ${outcome}`;
  });
  return `_work:_ ${parts.join(" · ")}`;
};

/** A capability call the answer asked for — the block is not prose. */
const capabilityLine = (message: ChatMessage): string | null => {
  const calls = parseCapabilityAnswer(message.text).blocks;
  if (calls.length === 0) return null;
  const parts = calls.map((call) =>
    call.error === null
      ? `${call.call ?? "capability"} ${JSON.stringify(call.args)} → requested`
      : `unparsable block → ${call.error}`,
  );
  return `_capability:_ ${parts.join(" · ")}`;
};

export const formatTranscript = (state: ChatState, now: Date = new Date()): string => {
  const lines: string[] = [];
  const title = state.session?.name ?? "new chat";
  lines.push(`# Cove chat — ${title}`);
  const meta = [now.toISOString(), usageLine(state)].filter((part) => part.length > 0).join(" · ");
  if (meta.length > 0) lines.push(`_${meta}_`);
  lines.push("");

  let turn = 0;
  for (const message of state.messages) {
    if (message.role === "user") turn += 1;
    const who = message.role === "user" ? "owner" : "assistant";
    lines.push(`## ${who}${message.role === "user" ? ` · turn ${turn}` : ""}`);

    const context = message.context ?? [];
    if (context.length > 0) {
      lines.push(`_context:_ ${context.map((entry) => contextItemLabel(entry.item)).join(" · ")}`);
    }
    // A capability block is an action, not prose: the copy shows the call, and
    // the answer the owner read without it.
    const parsed = parseCapabilityAnswer(message.text);
    if (parsed.visible.trim().length > 0) lines.push("", parsed.visible.trim());
    const work = workLine(message);
    if (work !== null) lines.push("", work);
    const capability = capabilityLine(message);
    if (capability !== null) lines.push("", capability);
    if (message.error !== undefined && message.error !== null && message.error.length > 0) {
      lines.push("", `_error:_ ${message.error}`);
    }
    lines.push("");
  }

  // The pending context is part of what the session carries, even unsent.
  if (state.attachments.length > 0) {
    lines.push("## pending context");
    for (const attachment of state.attachments) {
      lines.push(`- ${contextItemLabel(attachment.item)}`);
    }
    lines.push("");
  }

  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
};

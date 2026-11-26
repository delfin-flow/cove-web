import { describe, expect, it } from "vitest";

import { createClient } from "./client";
import { LENS_VIEW_SCHEMA, type Command, type Output } from "./protocol";
import { err, ok, type Result } from "./result";
import type { Transport } from "./transport";

interface Stub {
  readonly transport: Transport;
  readonly calls: { root: string; command: Command }[];
}

const stubTransport = (...responses: Result<Output>[]): Stub => {
  const calls: { root: string; command: Command }[] = [];
  const queue = [...responses];
  return {
    calls,
    transport: {
      kind: "http",
      async call(root: string, command: Command): Promise<Result<Output>> {
        calls.push({ root, command });
        return queue.shift() ?? err("core", "no stubbed response");
      },
      async subscribe() {
        return err("unsupported", "stub has no stream");
      },
    },
  };
};

const rendered: Output = {
  output: "rendered",
  data: {
    schema: LENS_VIEW_SCHEMA,
    version: 1,
    lens: "office",
    lens_version: 1,
    focus: "/inbox",
    data: { root: "/inbox" },
  },
};

describe("CoveClient typed bindings", () => {
  it("builds a lens-render command and resolves the view", async () => {
    const stub = stubTransport(ok(rendered));
    const client = createClient(stub.transport, "/default");

    const result = await client.lensRender("/inbox", "office");

    expect(stub.calls).toEqual([
      {
        root: "/inbox",
        command: { command: "lens-render", focus: "/inbox", lens: "office" },
      },
    ]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.lens).toBe("office");
  });

  it("omits the lens id when none is given", async () => {
    const stub = stubTransport(ok(rendered));
    await createClient(stub.transport, "/default").lensRender("/inbox");
    expect(stub.calls[0]?.command).toEqual({
      command: "lens-render",
      focus: "/inbox",
      lens: null,
    });
  });

  it("maps a mismatched output to a typed decode error", async () => {
    const stub = stubTransport(ok({ output: "text", data: "not a view" }));
    const result = await createClient(stub.transport, "/default").lensRender("/inbox");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe("decode");
  });

  it("propagates a core error value", async () => {
    const stub = stubTransport(err("core", "missing focus"));
    const result = await createClient(stub.transport, "/default").lensRender("/nope");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toBe("missing focus");
  });

  it("sends a prompt with explicit context items (S32)", async () => {
    const answer: Output = {
      output: "answer",
      data: {
        prompt: "summarise",
        response: "ok",
        accounting: {
          estimated_context_tokens: 3,
          estimated: true,
          context: { blocks: [], total_tokens: 3, estimated: true },
        },
      },
    };
    const stub = stubTransport(ok(answer));
    const context = [
      { kind: "note" as const, text: "budget is 3k" },
      { kind: "range" as const, path: "/notes/plan.md", start: 10, end: 20 },
    ];

    const result = await createClient(stub.transport, "/default").askWithContext(
      "summarise",
      context,
    );

    expect(stub.calls).toEqual([
      {
        root: "/default",
        command: { command: "ask-with-context", prompt: "summarise", context },
      },
    ]);
    expect(result.ok).toBe(true);
  });

  it("sends the appearance choice as a typed set-appearance command", async () => {
    const stub = stubTransport(err("core", "config is read-only"));
    const result = await createClient(stub.transport, "/default").setAppearance("dark");

    expect(stub.calls).toEqual([
      {
        root: "/default",
        command: { command: "set-appearance", appearance: "dark" },
      },
    ]);
    expect(result.ok).toBe(false);
  });
});

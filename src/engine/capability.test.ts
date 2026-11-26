import { describe, expect, it } from "vitest";

import { parseCapabilityAnswer } from "./capability";

const block = (payload: string): string => `<capability>${payload}</capability>`;

describe("parseCapabilityAnswer — the wire format", () => {
  it("leaves an answer without blocks alone", () => {
    const parsed = parseCapabilityAnswer("Three fields, one overdue.");
    expect(parsed.visible).toBe("Three fields, one overdue.");
    expect(parsed.blocks).toEqual([]);
  });

  it("strips the block and reads the call", () => {
    const parsed = parseCapabilityAnswer(
      `${block('{"call":"ui.set_text","args":{"slot":"form-summary","text":"One overdue."}}')}`,
    );
    expect(parsed.visible).toBe("");
    expect(parsed.blocks).toHaveLength(1);
    expect(parsed.blocks[0]).toMatchObject({
      index: 0,
      call: "ui.set_text",
      args: { slot: "form-summary", text: "One overdue." },
      error: null,
    });
  });

  it("keeps the prose and reads several blocks in order", () => {
    const parsed = parseCapabilityAnswer(
      `Done.\n${block('{"call":"ui.set_text","args":{"slot":"a","text":"one"}}')}\n` +
        `${block('{"call":"ui.set_text","args":{"slot":"b","text":"two"}}')}`,
    );
    expect(parsed.visible).toBe("Done.");
    expect(parsed.blocks.map((entry) => entry.args.slot)).toEqual(["a", "b"]);
    expect(parsed.blocks.map((entry) => entry.index)).toEqual([0, 1]);
  });

  it("refuses a block that is not JSON, and still strips it", () => {
    const parsed = parseCapabilityAnswer(`Before. ${block("not json")} After.`);
    expect(parsed.blocks[0]?.error).toMatch(/not valid JSON/);
    expect(parsed.visible).toBe("Before.  After.");
  });

  it("refuses a block with no call", () => {
    const parsed = parseCapabilityAnswer(block('{"args":{"slot":"a"}}'));
    expect(parsed.blocks[0]?.call).toBeNull();
    expect(parsed.blocks[0]?.error).toMatch(/names no call/);
  });

  it("refuses a call whose args are not an object", () => {
    const parsed = parseCapabilityAnswer(block('{"call":"ui.set_text","args":"slot"}'));
    expect(parsed.blocks[0]?.error).toMatch(/args are not an object/);
  });

  it("refuses a non-scalar argument — the wire is scalars only", () => {
    const parsed = parseCapabilityAnswer(
      block('{"call":"ui.set_text","args":{"slot":["a","b"]}}'),
    );
    expect(parsed.blocks[0]?.error).toMatch(/not a scalar/);
  });

  it("reads a block tolerant of whitespace and case", () => {
    const parsed = parseCapabilityAnswer("<CAPABILITY>\n {\"call\":\"ui.set_text\"}\n</Capability>");
    expect(parsed.blocks[0]?.call).toBe("ui.set_text");
    expect(parsed.blocks[0]?.args).toEqual({});
  });
});

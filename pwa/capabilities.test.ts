import { describe, expect, it } from "vitest";

import type { ContextItem } from "../src/client";
import { contextItemKey } from "../src/engine/context";
import {
  createSlotRegistry,
  decideCapability,
  grantForSkill,
  grantState,
  grantStatesFor,
  spendGrant,
  type CapabilityGrant,
} from "./capabilities";
import type { Skill } from "./skills";

const note: ContextItem = { kind: "note", text: "Skill: Summarise the form\n…" };

const skill: Skill = {
  id: "summarise-the-form",
  name: "Summarise the form",
  description: "",
  capabilities: ["ui.set_text"],
  slots: ["form-summary"],
  contexts: ["form"],
  instructions: "",
};

const grant = (overrides: Partial<CapabilityGrant> = {}): CapabilityGrant => ({
  ...(grantForSkill(skill, note) as CapabilityGrant),
  ...overrides,
});

const request = (args: Record<string, string | number | boolean>) => ({
  id: "assistant-1:0",
  call: "ui.set_text",
  args,
});

describe("decideCapability — the host's validation", () => {
  const grants = [grant()];
  const slots = ["form-summary", "location-readout"];

  it("performs a granted call into a declared slot", () => {
    const decision = decideCapability({
      request: request({ slot: "form-summary", text: "Three fields." }),
      grants,
      slots,
    });
    expect(decision.ok).toBe(true);
    expect(decision.slot).toBe("form-summary");
    expect(decision.grant?.key).toBe(contextItemKey(note));
  });

  it("refuses when no grant is active, and spends nothing", () => {
    const decision = decideCapability({
      request: request({ slot: "form-summary", text: "x" }),
      grants: [],
      slots,
    });
    expect(decision.ok).toBe(false);
    expect(decision.grant).toBeNull();
    expect(decision.reason).toMatch(/no active grant/);
  });

  it("refuses a slot the page did not declare — and hands the grant back to spend", () => {
    const decision = decideCapability({
      request: request({ slot: "not-a-slot", text: "x" }),
      grants,
      slots,
    });
    expect(decision.ok).toBe(false);
    expect(decision.grant).not.toBeNull();
    expect(decision.reason).toMatch(/not declared by this page/);
  });

  it("refuses markup in a text payload — and the grant is still consumed", () => {
    const decision = decideCapability({
      request: request({ slot: "form-summary", text: "<b>bold</b>" }),
      grants,
      slots,
    });
    expect(decision.ok).toBe(false);
    expect(decision.grant).not.toBeNull();
    expect(decision.reason).toMatch(/markup/);
  });

  it("refuses an argument the contract does not allow", () => {
    const decision = decideCapability({
      request: request({ slot: "form-summary", text: "x", href: "https://example.com" }),
      grants,
      slots,
    });
    expect(decision.ok).toBe(false);
    expect(decision.reason).toMatch(/unsupported argument/);
  });

  it("refuses a slot the skill did not list, even when the page declares it", () => {
    const decision = decideCapability({
      request: request({ slot: "location-readout", text: "x" }),
      grants,
      slots,
    });
    expect(decision.ok).toBe(false);
    expect(decision.reason).toMatch(/does not permit/);
  });

  it("refuses a call that sets nothing", () => {
    const decision = decideCapability({
      request: request({ slot: "form-summary" }),
      grants,
      slots,
    });
    expect(decision.ok).toBe(false);
    expect(decision.reason).toMatch(/sets nothing/);
  });

  it("does not accept a spent grant", () => {
    const spent = spendGrant(grant());
    expect(grantState(spent)).toBe("spent");
    const decision = decideCapability({
      request: request({ slot: "form-summary", text: "x" }),
      grants: [spent],
      slots,
    });
    expect(decision.ok).toBe(false);
    expect(decision.grant).toBeNull();
  });
});

describe("grants — the ledger's view", () => {
  it("only lists grants that can no longer be used", () => {
    const active = grant();
    const spent = spendGrant(grant({ key: "other" }));
    expect(grantStatesFor([active, spent])).toEqual({ other: "spent" });
  });

  it("is one-shot by default", () => {
    const created = grantForSkill(skill, note) as CapabilityGrant;
    expect(created.uses).toBe(1);
    expect(grantState(created)).toBe("active");
    expect(grantState(spendGrant(created))).toBe("spent");
  });
});

describe("createSlotRegistry — the declared slots", () => {
  it("only knows the slots the page registered", () => {
    const slots = createSlotRegistry();
    expect(slots.ids()).toEqual([]);
    slots.register("form-summary", document.createElement("p"));
    expect(slots.ids()).toEqual(["form-summary"]);
    expect(slots.has("form-summary")).toBe(true);
    expect(slots.has("page-title")).toBe(false);
    slots.register("form-summary", null);
    expect(slots.has("form-summary")).toBe(false);
  });

  it("writes text into the declared node and marks it filled", () => {
    const slots = createSlotRegistry();
    const node = document.createElement("p");
    slots.register("form-summary", node);
    slots.apply("form-summary", { text: "Three fields, one overdue." });
    expect(node.textContent).toBe("Three fields, one overdue.");
    expect(node.dataset.coveSlotFilled).toBe("true");
  });

  it("ignores a slot that is not registered", () => {
    const slots = createSlotRegistry();
    expect(() => slots.apply("missing", { text: "x" })).not.toThrow();
  });
});

describe("decideCapability — text capabilities (clipboard)", () => {
  const grant = {
    key: "clipboard",
    label: "Summarise the chat",
    capability: "clipboard.write",
    slots: [],
    uses: 1,
    used: 0,
  };

  const request = (args: Record<string, unknown>) => ({
    id: "call-1",
    turn: 1,
    call: "clipboard.write",
    args,
  });

  it("refuses when no grant exists, and spends nothing", () => {
    const decision = decideCapability({
      request: request({ text: "summary" }) as never,
      grants: [],
      slots: ["form-summary"],
    });
    expect(decision.ok).toBe(false);
    expect(decision.grant).toBeNull();
    expect(decision.reason).toContain("no active grant");
  });

  it("accepts plain text and spends the grant", () => {
    const decision = decideCapability({
      request: request({ text: "summary" }) as never,
      grants: [grant],
      slots: [],
    });
    expect(decision.ok).toBe(true);
    expect(decision.slot).toBeNull();
    expect(decision.args.text).toBe("summary");
  });

  it("refuses markup, and still names the grant so it is spent", () => {
    const decision = decideCapability({
      request: request({ text: "<b>summary</b>" }) as never,
      grants: [grant],
      slots: [],
    });
    expect(decision.ok).toBe(false);
    expect(decision.grant).not.toBeNull();
    expect(decision.reason).toContain("markup");
  });

  it("refuses a capability the page does not perform", () => {
    const decision = decideCapability({
      request: { id: "c", turn: 1, call: "fs.delete", args: {} } as never,
      grants: [grant],
      slots: [],
    });
    expect(decision.ok).toBe(false);
    expect(decision.reason).toContain("not a capability this page performs");
  });
});

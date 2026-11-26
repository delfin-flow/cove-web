// The page's half of the capability contract — slots and grants.
//
// The widget parses a `<capability>` block out of an answer and reports the
// intent; this module is where the *host* answers it: it owns the id → node map
// the page declares, decides whether the call is allowed, performs it, and
// records that the grant was consumed. The model never names a selector, never
// sees HTML and can never re-arm a grant (`docs/pwa-capabilities.md` §2–§4).
//
// Nothing here reads a DOM tree to discover slots: a slot exists only because
// the page registered it, under the id it chose.

import type { ContextItem } from "../src/client";
import type { CapabilityArg, CapabilityRequest } from "../src/engine/capability";
import { contextItemKey } from "../src/engine/context";
import type { Skill } from "./skills";

export type GrantState = "active" | "spent" | "expired";

/**
 * One capability instance the owner handed over by clicking *Add to context*.
 * Its budget is counted in uses — `uses: 1` is one-shot — and it is consumed on
 * use, not on success: a refusal still spends it, so a failed call can never be
 * retried by the model.
 */
export interface CapabilityGrant {
  /** Context item key of the note the grant was created with. */
  readonly key: string;
  /** The skill that was installed (for the panel and the journal). */
  readonly label: string;
  readonly capability: string;
  readonly slots: readonly string[];
  readonly uses: number;
  readonly used: number;
}

export const grantState = (grant: CapabilityGrant): GrantState =>
  grant.used < grant.uses ? "active" : "spent";

/** The grant map the ledger renders: only grants that are no longer usable. */
export const grantStatesFor = (
  grants: readonly CapabilityGrant[],
): Readonly<Record<string, "spent" | "expired">> => {
  const out: Record<string, "spent" | "expired"> = {};
  for (const grant of grants) {
    const state = grantState(grant);
    if (state !== "active") out[grant.key] = state;
  }
  return out;
};

/** A used-up copy of the grant — the only way a grant changes state. */
export const spendGrant = (grant: CapabilityGrant): CapabilityGrant => ({
  ...grant,
  used: grant.used + 1,
});

/** A grant created by running a skill, keyed by whatever the run produced. */
export const grantFor = (
  label: string,
  capability: string,
  slots: readonly string[],
  key: string,
): CapabilityGrant => ({ key, label, capability, slots, uses: 1, used: 0 });

/** The grant an installed skill creates. A skill with no capability creates none. */
export const grantForSkill = (skill: Skill, note: ContextItem): CapabilityGrant | null => {
  const capability = skill.capabilities[0];
  if (capability === undefined) return null;
  return {
    key: contextItemKey(note),
    label: skill.name,
    capability,
    slots: skill.slots,
    uses: 1,
    used: 0,
  };
};

/** Arguments a capability call may carry at all, per the contract. */
const ARGUMENT_NAMES: readonly string[] = ["slot", "text", "value", "disabled", "values", "amount"];

/**
 * The capabilities this page can perform, and the one argument that shapes each.
 * `slot` capabilities write declared DOM nodes; `text` capabilities act on the
 * value itself (the clipboard), so they name no slot.
 */
export const CAPABILITIES = {
  "ui.set_text": { argument: "slot" },
  "clipboard.write": { argument: "text" },
  /** Writes several declared form fields in one call (several slots, one use). */
  "form.fill": { argument: "fields" },
  /** A one-use mandate to pay: the page decides how it is performed. */
  "payment.charge": { argument: "amount" },
} as const;

export type CapabilityName = keyof typeof CAPABILITIES;

/** The only markup that must never reach a slot — a payload, not text. */
const HTML = /[<>]/;

export interface CapabilityDecision {
  /** The grant this call consumes; `null` when there was nothing to spend. */
  readonly grant: CapabilityGrant | null;
  readonly ok: boolean;
  readonly reason: string | null;
  readonly slot: string | null;
  readonly args: Readonly<Record<string, CapabilityArg>>;
}

const refuse = (
  grant: CapabilityGrant | null,
  reason: string,
  slot: string | null = null,
): CapabilityDecision => ({ grant, ok: false, reason, slot, args: {} });

/**
 * Decide one call. The order matters: an ungranted capability is refused
 * without spending anything (there is no grant to spend), while every check
 * after a grant is selected fails **and** hands the grant back for spending.
 */
export const decideCapability = ({
  request,
  grants,
  slots,
}: {
  readonly request: CapabilityRequest;
  readonly grants: readonly CapabilityGrant[];
  /** Slot ids the page declared. */
  readonly slots: readonly string[];
}): CapabilityDecision => {
  const spec = CAPABILITIES[request.call as CapabilityName] as
    | { readonly argument: "slot" | "text" | "fields" | "amount" }
    | undefined;
  if (spec === undefined) {
    return refuse(null, `${request.call} is not a capability this page performs`);
  }

  const active = grants.filter(
    (grant) => grant.capability === request.call && grantState(grant) === "active",
  );
  const first = active[0] ?? null;
  if (first === null) {
    return refuse(
      null,
      `no active grant for ${request.call} — add a skill to the context first`,
    );
  }

  const unknown = Object.keys(request.args).filter((name) => !ARGUMENT_NAMES.includes(name));
  if (unknown.length > 0) {
    return refuse(
      first,
      `unsupported argument ${unknown.map((name) => `"${name}"`).join(", ")} — a call may carry slot, text, value and disabled`,
    );
  }

  // Several fields in one call: every key must be a field the grant permits.
  if (spec.argument === "fields") {
    const values = request.args.values;
    if (typeof values !== "object" || values === null || Array.isArray(values)) {
      return refuse(first, "the call carries no field values");
    }
    const entries = Object.entries(values as Record<string, unknown>);
    if (entries.length === 0) return refuse(first, "the call carries no field values");
    for (const [field, value] of entries) {
      if (!first.slots.includes(field)) {
        return refuse(first, `${first.label} does not permit the field "${field}"`, field);
      }
      if (typeof value !== "string") return refuse(first, `"${field}" must be a string`, field);
      if (HTML.test(value)) {
        return refuse(first, `"${field}" contains markup — fields accept plain text`, field);
      }
    }
    return { grant: first, ok: true, reason: null, slot: null, args: {} };
  }

  // An amount: a number, spent once, with no DOM involved.
  if (spec.argument === "amount") {
    const amount = request.args.amount;
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
      return refuse(first, "the call carries no positive amount");
    }
    return { grant: first, ok: true, reason: null, slot: null, args: {} };
  }

  // A text capability consumes its grant with a plain value: no slot, no DOM.
  if (spec.argument === "text") {
    const text = request.args.text;
    if (typeof text !== "string" || text.trim().length === 0) {
      return refuse(first, "the call carries no text");
    }
    if (HTML.test(text)) {
      return refuse(first, "the call contains markup — plain text only");
    }
    return { grant: first, ok: true, reason: null, slot: null, args: { text } };
  }

  const slot = request.args.slot;
  if (typeof slot !== "string" || slot.trim().length === 0) {
    return refuse(first, "the call names no slot");
  }
  if (!slots.includes(slot)) {
    return refuse(first, `slot "${slot}" is not declared by this page`, slot);
  }

  // The skill's frontmatter is the permission boundary: a slot it did not list
  // is not its to fill, even when the page declares it.
  const grant = active.find((candidate) => candidate.slots.includes(slot)) ?? null;
  if (grant === null) {
    return refuse(
      first,
      `${first.label} does not permit ${request.call} → ${slot}`,
      slot,
    );
  }

  const args = request.args;
  for (const name of ["text", "value"] as const) {
    const value = args[name];
    if (value === undefined) continue;
    if (typeof value !== "string") {
      return refuse(grant, `"${name}" must be a string`, slot);
    }
    if (HTML.test(value)) {
      return refuse(grant, `"${name}" contains markup — slots accept plain text only`, slot);
    }
  }
  if (args.disabled !== undefined && typeof args.disabled !== "boolean") {
    return refuse(grant, `"disabled" must be true or false`, slot);
  }
  if (args.text === undefined && args.value === undefined && args.disabled === undefined) {
    return refuse(grant, "the call sets nothing", slot);
  }

  return { grant, ok: true, reason: null, slot, args };
};

/* ------------------------------------------------------------------ */
/* The declared slots                                                  */
/* ------------------------------------------------------------------ */

export interface SlotRegistry {
  register: (slot: string, node: HTMLElement | null) => void;
  /** The slot ids the page declared — the only addresses a call can use. */
  ids: () => readonly string[];
  has: (slot: string) => boolean;
  /** Perform a decided call on the declared node. */
  apply: (slot: string, args: Readonly<Record<string, CapabilityArg>>) => void;
}

/**
 * The page's declared slots. React mounts the node; this map is what makes it
 * addressable, and it is the whole of the model's reach.
 */
export const createSlotRegistry = (): SlotRegistry => {
  const nodes = new Map<string, HTMLElement>();
  return {
    register(slot, node) {
      if (node === null) nodes.delete(slot);
      else nodes.set(slot, node);
    },
    ids() {
      return [...nodes.keys()];
    },
    has(slot) {
      return nodes.has(slot);
    },
    apply(slot, args) {
      const node = nodes.get(slot);
      if (node === undefined) return;
      if (typeof args.text === "string") node.textContent = args.text;
      if (typeof args.value === "string" && "value" in node) {
        (node as HTMLInputElement).value = args.value;
      }
      if (typeof args.disabled === "boolean" && "disabled" in node) {
        (node as HTMLButtonElement).disabled = args.disabled;
      }
      // The slot now has content: the page styles `:empty` as the placeholder.
      node.dataset.coveSlotFilled = "true";
    },
  };
};

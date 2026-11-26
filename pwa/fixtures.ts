// The page's sample data: a small form and a location reading.
//
// Both are plain context items of the existing kinds — a form snapshot and a
// geolocation reading are `note`s. No new protocol concept is introduced: the
// page attaches what the owner chose to share, and the model reads it like any
// other note.

import type { ContextItem } from "../src/client";

export interface FormValues {
  readonly client: string;
  readonly task: string;
  readonly due: string;
}

export const EMPTY_FORM: FormValues = { client: "", task: "", due: "" };

const field = (value: string): string => (value.trim().length === 0 ? "(empty)" : value.trim());

/** The sample form's values, as the context item the skill reads. */
export const formContext = (values: FormValues, at: Date): ContextItem => ({
  kind: "note",
  text:
    `Form values — read ${at.toISOString()}.\n` +
    `Client: ${field(values.client)}\n` +
    `Task: ${field(values.task)}\n` +
    `Due: ${field(values.due)}`,
});

export interface Coordinates {
  readonly latitude: number;
  readonly longitude: number;
  /** Metres, as the browser reports it. */
  readonly accuracy: number;
}

/** One geolocation reading, as the context item the skill reads. */
export const locationContext = (coords: Coordinates, at: Date): ContextItem => ({
  kind: "note",
  text:
    `Location ${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)} ` +
    `(± ${Math.round(coords.accuracy)} m) — read ${at.toISOString()}.`,
});

/** Read the clipboard as a context item. Requires a user gesture (the click). */
export const readClipboard = async (): Promise<string> => {
  if (typeof navigator === "undefined" || navigator.clipboard === undefined) {
    throw new Error("This browser exposes no clipboard to read.");
  }
  const text = await navigator.clipboard.readText();
  if (text.trim().length === 0) throw new Error("The clipboard is empty.");
  return text;
};

/** One clipboard value as context — a `note`, since it has no source path. */
export const clipboardContext = (text: string, at: Date): ContextItem => ({
  kind: "note",
  text: `Clipboard (read at ${at.toISOString()})\n\n${text}`,
});

/**
 * Transcripts for the seeded sessions the picker offers. The browser core keeps
 * names only; the page owns these fixtures, so "summarise that chat" has
 * something real to read and the model does not invent one.
 */
export const SEEDED_TRANSCRIPTS: Readonly<Record<string, string>> = {
  "browser/invoice-drafts": [
    "owner: Draft October's invoice for Northwind Ltd, £420, due in 14 days.",
    "assistant: Drafted INV-2026-014 for £420.00, due 2 December, with the support-contract line.",
    "owner: Add a note about the late fee.",
    "assistant: Added '2% monthly on overdue balances'. Open question: whether Northwind agreed to that clause.",
  ].join("\n"),
  "browser/form-summary": [
    "owner: The client asked for a renewal of the support contract by Friday.",
    "assistant: Summary: Northwind Ltd, support contract renewal, due Friday. No price agreed yet.",
    "owner: Keep the sample form as the source of truth.",
  ].join("\n"),
  "browser/places-visited": [
    "owner: Where am I right now?",
    "assistant: 55.95, -3.19 (Edinburgh), accuracy about 20 m, read 18 November 09:12.",
    "owner: Keep the reading time, I check it against the visit log.",
  ].join("\n"),
};

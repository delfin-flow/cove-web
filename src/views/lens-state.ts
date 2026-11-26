// The lens-host state machine: turn a rendered envelope into one of the four
// states the host renders (loading is set by the caller while a call is in
// flight).

import {
  LENS_VIEW_SCHEMA,
  LENS_VIEW_VERSION,
  type LensView,
} from "../client";

export type LensState =
  | { readonly kind: "loading"; readonly focus: string }
  | { readonly kind: "error"; readonly focus: string; readonly message: string }
  | { readonly kind: "empty"; readonly focus: string }
  | {
      readonly kind: "degraded";
      readonly focus: string;
      readonly reason: string;
      readonly raw: unknown;
    }
  | { readonly kind: "ready"; readonly view: LensView };

/**
 * Classify a rendered view into the host's states. An unknown envelope is
 * *degraded*, not an error: the core answered, the client simply cannot read
 * this version — a defined fallback per P4.
 */
export const classifyView = (view: LensView): LensState => {
  if (view.schema !== LENS_VIEW_SCHEMA) {
    return {
      kind: "degraded",
      focus: view.focus,
      reason: `unknown view schema '${view.schema}'`,
      raw: view,
    };
  }
  if (view.version > LENS_VIEW_VERSION) {
    return {
      kind: "degraded",
      focus: view.focus,
      reason: `view version ${view.version} is newer than ${LENS_VIEW_VERSION}`,
      raw: view,
    };
  }
  if (view.lens === null) {
    return { kind: "empty", focus: view.focus };
  }
  return { kind: "ready", view };
};

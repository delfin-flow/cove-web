// Appearance — light / dark / system as a token-layer switch (design §4.5).
//
// The CSS holds light under `:root`, dark under `[data-theme="dark"]` plus a
// `prefers-color-scheme` mirror. "System" simply removes the attribute and lets
// the media query decide; a theme change is therefore a token change, never a
// structural one.

import type { Appearance } from "../client";

/** The cycle order of the top-bar control: light → dark → system. */
const ORDER: readonly Appearance[] = ["light", "dark", "system"];

/** The next appearance in the control's cycle. */
export const nextAppearance = (appearance: Appearance): Appearance =>
  ORDER[(ORDER.indexOf(appearance) + 1) % ORDER.length] ?? "light";

export const applyAppearance = (appearance: Appearance): void => {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (appearance === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", appearance);
  void applyWindowTheme(appearance);
};

/**
 * Keep the native window frame in step with the token theme — on Linux the GTK
 * header bar/border is painted by the window manager, not by CSS, and stays
 * light around a dark webview without this. A browser/fixture build has no
 * Tauri runtime, so the failure is ignored.
 */
const applyWindowTheme = async (appearance: Appearance): Promise<void> => {
  try {
    const { isTauri } = await import("@tauri-apps/api/core");
    if (!isTauri()) return;
    const { setTheme } = await import("@tauri-apps/api/app");
    await setTheme(appearance === "system" ? null : appearance);
  } catch {
    // No Tauri runtime (web dev, fixtures, tests): CSS alone is enough.
  }
};

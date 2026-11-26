// Fixture data for the standalone frontend (`?fixtures`).
//
// This module is app wiring, not a transport: it builds the protocol values the
// fixture transport serves (composition, page, lens views) from the same
// built-in default the shell falls back to, plus one representative office
// view. Component/appearance work then runs with no Tauri and no engine
// (`pnpm web:dev`, open `/?fixtures`).

import type { ConfigReport, LensView, OfficeLensPayload, ResolvedPage } from "../client";
import type { FixtureSet } from "../client";
import { defaultComposition, defaultPage } from "../shell/layout";

const OFFICE_FOCUS = "/office";

/** A representative office view — enough to exercise every panel. */
const officePayload: OfficeLensPayload = {
  view: "cove.lens.office",
  root: OFFICE_FOCUS,
  plan: {
    sections: [
      {
        title: "Now",
        active: true,
        items: [{ what: "Ship the composition shell", next_action: "render" }],
      },
    ],
  },
  handoffs: [
    {
      stem: "2026-10-14-02-flash-cove-s29-shell-render",
      path: `${OFFICE_FOCUS}/handoffs/open/2026-10-14-02-flash-cove-s29-shell-render.md`,
      title: "Render the composition shell",
      status: "open",
      content: "",
    },
    {
      stem: "2026-10-14-01-flash-cove-s29-composition-core",
      path: `${OFFICE_FOCUS}/handoffs/done/2026-10-14-01-flash-cove-s29-composition-core.md`,
      title: "Composition core",
      status: "done",
      content: "",
    },
  ],
  todo: [
    {
      name: "2026-10-14-cove-view-review.md",
      path: `${OFFICE_FOCUS}/todo/2026-10-14-cove-view-review.md`,
      title: "Review the shell view",
      is_dir: false,
    },
  ],
  docs: [],
};

const officeView: LensView = {
  schema: "cove.lens.view",
  version: 1,
  lens: "office",
  lens_version: 1,
  focus: OFFICE_FOCUS,
  data: officePayload,
};

const configReport = (): ConfigReport => {
  const layout = defaultComposition();
  return {
    config_dir: "~/.config/cove",
    general_path: "~/.config/cove/config.json",
    layout_path: "~/.config/cove/layout.json",
    general: {
      schema: 1,
      providers: { engine: "fixtures", model: null, entries: [] },
      paths: { office: OFFICE_FOCUS },
      defaults: { appearance: "system", confirm_destructive: true },
    },
    layout,
    warnings: [],
  };
};

const page = (): ResolvedPage => defaultPage();

/** The fixture set served when the app runs standalone. */
export const standaloneFixtures = (): FixtureSet => ({
  config: configReport(),
  page: page(),
  views: { office: officeView },
  availableViews: [
    { id: "home", title: "Home", bound: true },
    { id: "office", title: "Office", bound: false },
  ],
  changes: [],
  log: [],
  context: { blocks: [], total_tokens: 0, estimated: true },
  files: {
    "/office/plan.md": [
      "# Plan",
      "",
      "- Ship the cold-start chat",
      "- Attach context by reference",
      "- Ask before categorising a dropped note",
      "- Prove it in the running window",
    ].join("\n"),
  },
});

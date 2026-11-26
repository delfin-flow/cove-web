import { describe, expect, it } from "vitest";

import { createFixtureTransport } from "./fixtures";
import type { ConfigReport, LensView, ResolvedPage } from "./protocol";

const page: ResolvedPage = {
  workspace: { id: "office", title: "Office", icon: "inbox", focus: "/office", active: true },
  layout: { kind: "stack", widgets: [] },
  warnings: [],
};

const config: ConfigReport = {
  config_dir: "/cfg",
  general_path: "/cfg/config.json",
  layout_path: "/cfg/layout.json",
  general: {
    schema: 1,
    providers: { entries: [] },
    paths: { office: "/office" },
    defaults: { appearance: "system", confirm_destructive: true },
  },
  layout: { active: "office", workspaces: [] },
  warnings: [],
};

const view: LensView = {
  schema: "cove.lens.view",
  version: 1,
  lens: "office",
  lens_version: 1,
  focus: "/office",
  data: {},
};

const transport = createFixtureTransport({ config, page, views: { office: view } });

describe("fixture transport", () => {
  it("serves config and layout from the fixture set", async () => {
    await expect(transport.call("", { command: "config" })).resolves.toEqual({
      ok: true,
      value: { output: "config", data: config },
    });
    await expect(transport.call("", { command: "layout" })).resolves.toEqual({
      ok: true,
      value: { output: "layout", data: page },
    });
  });

  it("serves a lens view by lens id", async () => {
    const result = await transport.call("", {
      command: "lens-render",
      focus: "/office",
      lens: "office",
    });
    expect(result).toEqual({ ok: true, value: { output: "rendered", data: view } });
  });

  it("answers an unknown lens with the typed empty view, not an error", async () => {
    const result = await transport.call("", {
      command: "lens-render",
      focus: "/office",
      lens: "nope",
    });
    expect(result.ok && result.value.output === "rendered" && result.value.data.lens).toBe(null);
  });

  it("answers ask without an engine", async () => {
    const result = await transport.call("", { command: "ask", prompt: "hello" });
    expect(result.ok && result.value.output).toBe("answer");
  });

  it("reports an unimplemented command as a typed core error", async () => {
    const result = await transport.call("", { command: "status" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe("core");
  });

  it("does not stream engine events", async () => {
    const result = await transport.subscribe("event", () => undefined);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe("unsupported");
  });
});

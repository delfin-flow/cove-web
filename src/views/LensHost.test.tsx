import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LENS_VIEW_SCHEMA, type LensView } from "../client";
import { LensHost } from "./LensHost";
import { classifyView, type LensState } from "./lens-state";

const view = (overrides: Partial<LensView>): LensView => ({
  schema: LENS_VIEW_SCHEMA,
  version: 1,
  lens: "markdown",
  lens_version: 1,
  focus: "/tmp/a.md",
  data: {
    path: "/tmp/a.md",
    title: "Hello",
    headings: [{ level: 1, text: "Hello" }],
    heading_count: 1,
    frontmatter: {},
    bytes: 7,
    binary: false,
  },
  ...overrides,
});

describe("LensHost — the four states", () => {
  it("renders loading", () => {
    const state: LensState = { kind: "loading", focus: "/tmp/a.md" };
    render(<LensHost state={state} />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading /tmp/a.md");
  });

  it("renders an error", () => {
    const state: LensState = { kind: "error", focus: "/nope", message: "boom" };
    render(<LensHost state={state} />);
    expect(screen.getByRole("alert")).toHaveTextContent("boom");
  });

  it("renders the typed empty view", () => {
    const state: LensState = { kind: "empty", focus: "/tmp/plain" };
    render(<LensHost state={state} />);
    expect(screen.getByText(/No lens applies/)).toBeInTheDocument();
  });

  it("renders a degraded envelope with the raw fallback", () => {
    const state: LensState = {
      kind: "degraded",
      focus: "/tmp/x",
      reason: "view version 99 is newer than 1",
      raw: { schema: "future", version: 99 },
    };
    render(<LensHost state={state} />);
    expect(screen.getByText(/Degraded:/)).toHaveTextContent("newer than 1");
    expect(screen.getByText(/"version": 99/)).toBeInTheDocument();
  });
});

describe("classifyView", () => {
  it("treats a null lens as empty", () => {
    expect(classifyView(view({ lens: null, data: null })).kind).toBe("empty");
  });

  it("treats an unknown schema as degraded", () => {
    const state = classifyView(view({ schema: "other.view" }));
    expect(state.kind).toBe("degraded");
  });

  it("treats a newer envelope version as degraded", () => {
    expect(classifyView(view({ version: 2 })).kind).toBe("degraded");
  });

  it("accepts a known envelope", () => {
    expect(classifyView(view({})).kind).toBe("ready");
  });
});

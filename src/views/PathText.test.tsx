import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PathText } from "./PathText";

describe("PathText — paths in prose are actionable", () => {
  it("turns an absolute path into a button", () => {
    const onOpen = vi.fn();
    render(<PathText text="See /office/PLAN.md for details." onOpen={onOpen} />);
    fireEvent.click(screen.getByRole("button", { name: "/office/PLAN.md" }));
    expect(onOpen).toHaveBeenCalledWith("/office/PLAN.md");
  });

  it("finds a bare filename and a path inside JSON without swallowing punctuation", () => {
    const onOpen = vi.fn();
    render(
      <PathText
        text={'{"path":"/office/PLAN.md"} and 2026-10-14-02-flash-cove.md, ok'}
        onOpen={onOpen}
      />,
    );
    const links = screen.getAllByRole("button");
    expect(links.map((link) => link.textContent)).toEqual([
      "/office/PLAN.md",
      "2026-10-14-02-flash-cove.md",
    ]);
    fireEvent.click(links[1] as HTMLElement);
    expect(onOpen).toHaveBeenCalledWith("2026-10-14-02-flash-cove.md");
  });

  it("leaves ordinary prose alone", () => {
    render(<PathText text="Nothing to open here." onOpen={() => undefined} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("PathText — no false positives", () => {
  it("does not link a bare command argument or a ratio", () => {
    render(
      <PathText text="ls handoffs/open and 1/3 of the work" onOpen={() => undefined} />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

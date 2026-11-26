import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Select } from "./Select";

const options = [
  { value: "flash", label: "Flash" },
  { value: "pro", label: "Pro" },
];

describe("Select — the shared dropdown", () => {
  it("opens, selects, and reports the chosen value", () => {
    const onChange = vi.fn();
    render(<Select label="Model" value="flash" options={options} onChange={onChange} />);
    expect(screen.getByRole("button", { name: "Model" })).toHaveTextContent("Flash");

    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    expect(screen.getByRole("listbox", { name: "Model" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Flash" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    fireEvent.mouseDown(screen.getByRole("option", { name: "Pro" }));
    expect(onChange).toHaveBeenCalledWith("pro");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("drives the list from the keyboard", () => {
    const onChange = vi.fn();
    render(<Select label="Model" value="flash" options={options} onChange={onChange} />);
    const button = screen.getByRole("button", { name: "Model" });

    fireEvent.keyDown(button, { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "ArrowDown" });
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("pro");

    fireEvent.keyDown(button, { key: "ArrowUp" });
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("closes on a click outside and shows the placeholder with no value", () => {
    render(
      <Select
        label="Model"
        value=""
        placeholder="Model…"
        options={options}
        onChange={() => undefined}
      />,
    );
    expect(screen.getByRole("button", { name: "Model" })).toHaveTextContent("Model…");
    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});

describe("Select — the filter field", () => {
  const many = [
    { value: "deepseek-flash", label: "DeepSeek Flash" },
    { value: "deepseek-v4-pro", label: "DeepSeek V4 Pro" },
    { value: "openai-mini", label: "OpenAI Mini" },
  ];

  it("narrows by any substring of the label, case-insensitively", () => {
    const onChange = vi.fn();
    render(<Select label="Model" searchable value="" options={many} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Model" }));

    fireEvent.change(screen.getByLabelText("Filter Model"), { target: { value: "V4" } });
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "DeepSeek V4 Pro",
    ]);

    fireEvent.change(screen.getByLabelText("Filter Model"), { target: { value: "deep" } });
    expect(screen.getAllByRole("option")).toHaveLength(2);

    fireEvent.change(screen.getByLabelText("Filter Model"), { target: { value: "zzz" } });
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText("No match")).toBeInTheDocument();
  });

  it("picks the filtered option with Enter", () => {
    const onChange = vi.fn();
    render(<Select label="Model" searchable value="" options={many} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Model" }));
    const field = screen.getByLabelText("Filter Model");
    fireEvent.change(field, { target: { value: "pro" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("deepseek-v4-pro");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("has no filter field when the list is not searchable", () => {
    render(<Select label="Thinking" value="" options={many} onChange={() => undefined} />);
    fireEvent.click(screen.getByRole("button", { name: "Thinking" }));
    expect(screen.queryByLabelText("Filter Thinking")).not.toBeInTheDocument();
  });
});

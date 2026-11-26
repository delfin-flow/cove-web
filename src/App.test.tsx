import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Command, Transport } from "./client";
import { App } from "./App";

// Record the commands the app sends and let one test make the save fail. The
// transport is the real fixture adapter, so the app still renders a full shell.
const state = vi.hoisted(() => ({
  calls: [] as Command[],
  failSave: false,
}));

vi.mock("./client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./client")>();
  const { standaloneFixtures } = await import("./dev/fixtures");
  const fixture = actual.createFixtureTransport(standaloneFixtures());
  const transport: Transport = {
    ...fixture,
    async call(root, command) {
      state.calls.push(command);
      if (state.failSave && command.command === "set-appearance") {
        return actual.err("core", "the config file is not writable");
      }
      return fixture.call(root, command);
    },
  };
  return { ...actual, selectTransport: () => transport };
});

const settle = async (): Promise<void> => {
  await waitFor(() => {
    expect(state.calls.some((command) => command.command === "config")).toBe(true);
    expect(state.calls.some((command) => command.command === "log")).toBe(true);
  });
};

describe("App — chat-first cold start", () => {
  beforeEach(() => {
    state.calls.length = 0;
    state.failSave = false;
    window.history.replaceState({}, "", "/");
    window.localStorage.clear();
  });

  it("shows the global chat and makes no lens or layout calls", async () => {
    render(<App />);
    await settle();

    expect(await screen.findByRole("region", { name: "Chat" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Workspaces" })).toHaveTextContent("Chat");
    expect(state.calls.some((command) => command.command === "layout")).toBe(false);
    expect(state.calls.some((command) => command.command === "lens-render")).toBe(false);
    // The old implicit workspace context block is gone.
    expect(screen.queryByText("Workspace")).not.toBeInTheDocument();
  });
});

describe("App — appearance", () => {
  beforeEach(() => {
    state.calls.length = 0;
    state.failSave = false;
    window.history.replaceState({}, "", "/");
    window.localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
  });

  it("applies the next appearance immediately and persists it", async () => {
    render(<App />);
    await settle();

    fireEvent.click(await screen.findByRole("button", { name: "Appearance: System" }));

    await waitFor(() => {
      expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    });
    expect(state.calls).toContainEqual({
      command: "set-appearance",
      appearance: "light",
    });
  });

  it("restores the previous appearance when the save fails", async () => {
    render(<App />);
    await settle();
    fireEvent.click(await screen.findByRole("button", { name: "Appearance: System" }));
    await waitFor(() => {
      expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    });

    state.failSave = true;
    fireEvent.click(screen.getByRole("button", { name: "Appearance: Light" }));

    await waitFor(() => {
      expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    });
    expect(screen.getAllByText("Appearance not saved").length).toBeGreaterThan(0);
  });
});

describe("App — page manager", () => {
  beforeEach(() => {
    state.calls.length = 0;
    state.failSave = false;
    window.history.replaceState({}, "", "/");
    window.localStorage.clear();
  });

  const addPage = async (title: string): Promise<void> => {
    fireEvent.click(await screen.findByRole("button", { name: "Add page" }));
    const dialog = await screen.findByRole("dialog", { name: "Add page" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Title" }), {
      target: { value: title },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Browse…" }));
    await waitFor(() => {
      expect(
        (within(dialog).getByRole("textbox", { name: "Directory" }) as HTMLInputElement).value,
      ).toBe("/home/owner/projects");
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add page" }));
  };

  it("adds a page through the dialog and puts it in the rail", async () => {
    render(<App />);
    await settle();

    await addPage("Client A");

    expect(await screen.findByRole("button", { name: "Client A" })).toBeInTheDocument();
    expect(state.calls).toContainEqual({
      command: "binding-add",
      id: null,
      title: "Client A",
      icon: null,
      dir: "/home/owner/projects",
      view: "home",
    });
    expect(state.calls.some((command) => command.command === "binding-add")).toBe(true);
  });

  it("removes a page through its menu and falls back to home", async () => {
    render(<App />);
    await settle();
    await addPage("Client A");
    await screen.findByRole("button", { name: "Client A" });

    fireEvent.click(screen.getByRole("button", { name: "Page actions: Client A" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove Client A" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Client A" })).not.toBeInTheDocument();
    });
    expect(state.calls.some((command) => command.command === "binding-remove")).toBe(true);
    // The active page was the removed one: the shell opens home again.
    expect(screen.getByRole("button", { name: "Chat" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("offers no remove action for the home page", async () => {
    render(<App />);
    await settle();

    fireEvent.click(screen.getByRole("button", { name: "Page actions: Chat" }));
    expect(screen.getByRole("menuitem", { name: "Remove" })).toBeDisabled();
  });
});

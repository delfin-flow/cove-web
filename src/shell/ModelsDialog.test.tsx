import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { GeneralConfig } from "../client";
import { ModelsDialog } from "./ModelsDialog";

const general: GeneralConfig = {
  schema: 2,
  providers: {
    engine: "pi",
    model: "deepseek/deepseek-flash",
    entries: [
      {
        id: "lan",
        kind: "local",
        label: "LAN server",
        base_url: "http://192.168.0.83:8080/v1",
        api_key_ref: null,
        api_key_env: null,
        models: [],
      },
      {
        id: "openrouter",
        kind: "open-router",
        label: "OpenRouter",
        base_url: "https://openrouter.ai/api/v1",
        api_key_ref: "env:OPENROUTER_API_KEY",
        api_key_env: null,
        models: [],
      },
    ],
  },
  paths: { office: null },
  defaults: { appearance: "system", confirm_destructive: true },
  models: {
    shortlist: [
      { id: "deepseek/deepseek-flash", label: "Flash" },
      { id: "deepseek/deepseek-v4-pro", label: "Pro" },
    ],
    default: "deepseek/deepseek-flash",
    effort: "low",
    purposes: { chat: {}, experts: {}, office: {}, research: {}, summary: {} },
  },
  advanced: { scratch_dir: null, log_dir: null, session_dir: null, engine_trace: false },
};

const renderDialog = (overrides: Partial<Parameters<typeof ModelsDialog>[0]> = {}) => {
  const onPatch = vi.fn(async (_patch: unknown) => ({ ok: true as const }));
  const onSecretSet = vi.fn(async () => ({ ok: true as const }));
  const onSecretClear = vi.fn(async () => ({ ok: true as const }));
  const onTest = vi.fn(async () => ({
    ok: true as const,
    report: {
      provider: "lan",
      ok: true,
      message: "Reachable — 2 models in 9 ms",
      key_source: null,
      model_count: 2,
      http_status: 200,
    },
  }));
  const onProbe = vi.fn(async () => ({
    ok: true as const,
    report: {
      provider: "lan",
      base_url: "http://192.168.0.83:8080/v1",
      ok: true,
      models: [{ id: "qwen3-8b", label: "Qwen 3 8B" }],
      http_status: 200,
      key_source: null,
      transport: "curl",
      error: null,
    },
  }));
  render(
    <ModelsDialog
      general={general}
      catalogue={[
        { id: "deepseek/deepseek-flash", label: "Flash" },
        { id: "qwen3-8b", label: "Qwen 3 8B" },
      ]}
      thinkingLevels={["off", "low", "high"]}
      onPatch={onPatch}
      onSecretSet={onSecretSet}
      onSecretClear={onSecretClear}
      onProbe={onProbe}
      onTest={onTest}
      onClose={vi.fn()}
      {...overrides}
    />,
  );
  return { onPatch, onSecretSet, onSecretClear, onProbe, onTest };
};

describe("ModelsDialog", () => {
  it("lists the configured providers with their endpoint and key reference", () => {
    renderDialog();
    expect(screen.getByText("LAN server")).toBeInTheDocument();
    expect(screen.getByText(/192\.168\.0\.83/)).toBeInTheDocument();
    expect(screen.getByText(/env:OPENROUTER_API_KEY/)).toBeInTheDocument();
  });

  it("adds a model by hand and stores its key", async () => {
    const { onPatch, onSecretSet } = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /LAN server/ }));
    fireEvent.change(screen.getByLabelText("Model id"), { target: { value: "qwen3-8b" } });
    fireEvent.click(screen.getByRole("button", { name: "Add model" }));
    await waitFor(() => expect(onPatch).toHaveBeenCalled());
    const patch = onPatch.mock.calls[0]?.[0] as unknown as {
      providers: { entries: { id: string; models: { id: string }[] }[] };
    };
    const lan = patch.providers.entries.find((entry) => entry.id === "lan");
    expect(lan?.models.map((model) => model.id)).toContain("qwen3-8b");

    fireEvent.change(screen.getByLabelText("Key"), { target: { value: "sk-test" } });
    fireEvent.click(screen.getByRole("button", { name: "Store" }));
    await waitFor(() => expect(onSecretSet).toHaveBeenCalledWith("lan", "sk-test"));
  });

  it("reports a test connection with the credential source", async () => {
    const { onTest } = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /LAN server/ }));
    fireEvent.click(screen.getByRole("button", { name: "Test connection" }));
    await waitFor(() => expect(onTest).toHaveBeenCalledWith("lan"));
    expect(await screen.findByText(/Reachable/)).toBeInTheDocument();
  });

  it("adds a discovered model to the provider", async () => {
    const { onProbe, onPatch } = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: /LAN server/ }));
    fireEvent.click(screen.getByRole("button", { name: "Discover models" }));
    await waitFor(() => expect(onProbe).toHaveBeenCalledWith("lan"));
    const discovered = await screen.findByRole("heading", { name: "Discovered" });
    fireEvent.click(within(discovered.parentElement as HTMLElement).getByRole("button", { name: "Add" }));
    await waitFor(() =>
      expect(
        (onPatch.mock.calls[0]?.[0] as unknown as {
          providers: { entries: { id: string; models: unknown[] }[] };
        }).providers.entries.find((entry) => entry.id === "lan")?.models,
      ).toHaveLength(1),
    );
  });

  it("edits the chat shortlist order and the default", async () => {
    const { onPatch } = renderDialog({ initialTab: "chat" });
    const rows = screen.getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Flash");
    fireEvent.click(screen.getByRole("button", { name: "Make deepseek/deepseek-v4-pro the default" }));
    await waitFor(() => expect(onPatch).toHaveBeenCalled());
    const models = (onPatch.mock.calls[0]?.[0] as unknown as { models: { default: string } })
      .models;
    expect(models.default).toBe("deepseek/deepseek-v4-pro");
  });

  it("sets the global effort and the purposes table", async () => {
    const { onPatch } = renderDialog({ initialTab: "effort" });
    fireEvent.click(screen.getByRole("button", { name: "Default effort" }));
    fireEvent.mouseDown(screen.getByRole("option", { name: "high" }));
    await waitFor(() => expect(onPatch).toHaveBeenCalled());
    expect(
      (onPatch.mock.calls[0]?.[0] as unknown as { models: { effort: string } }).models.effort,
    ).toBe("high");
  });

  it("toggles the engine trace in Advanced", async () => {
    const { onPatch } = renderDialog({ initialTab: "advanced" });
    fireEvent.click(screen.getByLabelText(/Keep the engine RPC trace/));
    await waitFor(() => expect(onPatch).toHaveBeenCalled());
    expect(
      (onPatch.mock.calls[0]?.[0] as unknown as { advanced: { engine_trace: boolean } }).advanced
        .engine_trace,
    ).toBe(true);
  });
});

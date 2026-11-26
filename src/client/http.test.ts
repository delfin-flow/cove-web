import { afterEach, describe, expect, it, vi } from "vitest";

import { createHttpTransport } from "./http";

const respondWith = (status: number, body: unknown): void => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );
};

describe("HttpTransport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("flattens office_root with the command and unwraps a success envelope", async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(JSON.stringify({ ok: true, output: "text", data: "hi" })),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await createHttpTransport("http://localhost:1234").call("/inbox", {
      command: "read",
      file: "/inbox/a.md",
    });

    expect(result).toEqual({ ok: true, value: { output: "text", data: "hi" } });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("http://localhost:1234");
    expect(JSON.parse(String(init?.body))).toEqual({
      office_root: "/inbox",
      command: "read",
      file: "/inbox/a.md",
    });
  });

  it("turns a core error envelope into an error value", async () => {
    respondWith(400, { ok: false, error: "missing office" });
    const result = await createHttpTransport("http://localhost:1234").call("/x", {
      command: "status",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe("core");
      expect(result.error.message).toBe("missing office");
    }
  });

  it("reports an unreachable server as a transport error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("connection refused");
      }),
    );
    const result = await createHttpTransport("http://localhost:9").call("/x", {
      command: "status",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe("transport");
  });

  it("reports streaming as unsupported", async () => {
    const result = await createHttpTransport("http://localhost:1234").subscribe(
      "event",
      () => undefined,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.kind).toBe("unsupported");
  });
});

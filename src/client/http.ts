// The HTTP adapter — the transport used from a plain browser tab against a
// `cove headless` (serving) instance.
//
// The wire shape is the server's: `{ office_root, ...command }` in, the typed
// `Output` (plus an `ok` flag) out. Streaming is not part of the request/
// response transport, so `subscribe` reports `unsupported` rather than failing
// silently.

import type { Command, Output } from "./protocol";
import { err, ok, type Result } from "./result";
import type { FolderPickerCapability, Transport } from "./transport";

interface ErrorBody {
  readonly ok: false;
  readonly error?: string;
}

const parseError = (body: unknown): string => {
  if (typeof body === "object" && body !== null && "error" in body) {
    const message = (body as ErrorBody).error;
    if (typeof message === "string" && message.length > 0) return message;
  }
  return "the server returned an error";
};

export const createHttpTransport = (baseUrl: string): Transport & FolderPickerCapability => ({
  kind: "http",

  async call(officeRoot: string, command: Command): Promise<Result<Output>> {
    let response: Response;
    try {
      response = await fetch(baseUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ office_root: officeRoot, ...command }),
      });
    } catch (cause) {
      return err("transport", `cannot reach ${baseUrl}: ${String(cause)}`);
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch (cause) {
      return err("decode", `invalid JSON from ${baseUrl}: ${String(cause)}`);
    }

    if (typeof body !== "object" || body === null || !("ok" in body)) {
      return err("decode", "response is not a Cove envelope");
    }
    if ((body as { ok: unknown }).ok !== true) {
      return err("core", parseError(body));
    }

    // Strip the envelope's `ok`; what remains is the adjacently-tagged Output.
    const { ok: _ok, ...output } = body as Record<string, unknown> & { ok: true };
    return ok(output as unknown as Output);
  },

  async subscribe(): Promise<Result<never>> {
    return err(
      "unsupported",
      "the HTTP transport is request/response only — no engine event stream",
    );
  },

  async pickFolder(): Promise<Result<string | null>> {
    return err(
      "unsupported",
      "a browser tab has no native folder picker — type the path instead",
    );
  },
});

// A minimal `Either`-style result. The client never throws across a boundary:
// every fallible operation returns a value the caller must match.

/** The failure kinds the client can produce. */
export type ClientErrorKind =
  | "transport" // the transport itself failed (network, IPC missing)
  | "core" // the core answered with a typed error
  | "unsupported" // the transport cannot do this (e.g. no event stream)
  | "decode"; // the payload did not match the protocol

export interface ClientError {
  readonly kind: ClientErrorKind;
  readonly message: string;
}

export type Result<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ClientError };

export const ok = <T>(value: T): Result<T> => ({ ok: true, value });

export const err = (kind: ClientErrorKind, message: string): Result<never> => ({
  ok: false,
  error: { kind, message },
});

export const mapResult = <T, U>(
  result: Result<T>,
  f: (value: T) => U,
): Result<U> => (result.ok ? ok(f(result.value)) : result);

export const unwrapOr = <T>(result: Result<T>, fallback: T): T =>
  result.ok ? result.value : fallback;

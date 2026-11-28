import type { Caller } from "@open-apiary/schema";

/**
 * The input of a call, as the framework hands it over. Each part is what the
 * request carried, with no parse. The core runs the validators of the
 * endpoint on it. A missing `path`, `query`, or `headers` counts as an empty
 * object.
 */
export interface RawInput {
  path?: unknown;
  query?: unknown;
  headers?: unknown;
  body?: unknown;
}

/** The answer of a call: the success status and the validated body. */
export interface Result<T> {
  status: number;
  body: T;
}

/** One issue of an input or an output that fails its validator. */
export interface Issue {
  /** The part of the input, or `output`. */
  readonly part: "path" | "query" | "headers" | "body" | "output";

  /** The path of the value inside the part. */
  readonly path: readonly PropertyKey[];

  /** What is wrong with the value. */
  readonly message: string;
}

/** The options of {@link invoke}. */
export interface Options {
  /**
   * Decides whether a caller may call an endpoint with the given scopes. The
   * default requires every scope of the endpoint in the scopes of the
   * caller. The core does not call it for an endpoint with no scopes.
   */
  authorize?: (caller: Caller, scopes: readonly string[]) => boolean;
}

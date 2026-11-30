import type { z } from "zod";
import type {
  AnyEndpoint,
  BodyValidators,
  Caller,
  Context,
  OutputOfEndpoint,
} from "@open-apiary/schema";
import type { Issue, Options, RawInput, Result } from "./types";

import { makeContainer } from "@open-apiary/container";
import { DEFINITION, operationId } from "@open-apiary/schema";

import {
  ForbiddenError,
  InvalidInputError,
  InvalidOutputError,
  UnhandledEndpointError,
} from "./error";

/** The parts of an input, in the order the core parses them. */
const PARTS = ["path", "query", "headers", "body"] as const;

/** The container of a call with no container: it has no service. */
const EMPTY = makeContainer<Context>();

/** The default authorization: the caller holds every scope of the endpoint. */
const subset = (caller: Caller, scopes: readonly string[]): boolean =>
  scopes.every((scope) => caller.scopes.includes(scope));

/** Turns the issues of a Zod error into issues of one part. */
const issuesOf = (part: Issue["part"], error: z.ZodError): Issue[] =>
  error.issues.map((issue) => ({
    part,
    path: issue.path,
    message: issue.message,
  }));

/**
 * Parses each part of a raw input with its validator. A part with no
 * validator is left out of the result. The function parses every part before
 * it fails, so the error lists the issues of all of them.
 *
 * @throws InvalidInputError when a part fails its validator.
 */
export const parseInput = (
  validators: BodyValidators,
  raw: RawInput,
): { [part: string]: unknown } => {
  const input: { [part: string]: unknown } = {};
  const issues: Issue[] = [];
  for (const part of PARTS) {
    const validator = validators[part];
    if (validator === undefined) {
      continue;
    }
    const value = raw[part] ?? (part === "body" ? undefined : {});
    const result = validator.safeParse(value);
    if (result.success) {
      input[part] = result.data;
    } else {
      issues.push(...issuesOf(part, result.error));
    }
  }
  if (issues.length > 0) {
    throw new InvalidInputError(issues);
  }
  return input;
};

/**
 * Calls one endpoint. The function checks the scopes of the caller, parses
 * each part of the input, runs the handler, and parses what the handler
 * returns with the output validator. The handler runs in one scope of the
 * container of the options: a scoped service that it resolves is built once
 * for the call, and disposed when the handler ends, whether it returns or
 * throws. The function holds no state: the endpoint is the
 * whole of what it needs, so a route that imports one endpoint loads nothing
 * of the others.
 *
 * ```ts
 * const { status, body } = await invoke(
 *   getUser,
 *   { path: { id } },
 *   { scopes: ["users:read"] },
 * );
 * ```
 *
 * @param endpoint - The endpoint.
 * @param raw - The input, as the request carried it.
 * @param caller - Who calls.
 * @param options - The authorization function and the container.
 * @throws ForbiddenError when the caller lacks a scope of the endpoint.
 * @throws InvalidInputError when a part of the input fails its validator.
 * @throws UnhandledEndpointError when the endpoint has no handler.
 * @throws InvalidOutputError when the handler returns a value that fails the
 * output validator.
 * @throws When a scoped service fails to dispose after a handler that
 * returned.
 */
export const invoke = async <E extends AnyEndpoint>(
  endpoint: E,
  raw: RawInput,
  caller: Caller,
  options: Options = {},
): Promise<Result<OutputOfEndpoint<E>>> => {
  const definition = endpoint[DEFINITION];
  const authorize = options.authorize ?? subset;

  if (definition.scopes.length > 0 && !authorize(caller, definition.scopes)) {
    throw new ForbiddenError(definition.scopes);
  }
  const input = parseInput(definition.input, raw);

  const id = operationId(definition);
  if (definition.handler === undefined) {
    throw new UnhandledEndpointError(id);
  }
  const scope = (options.container ?? EMPTY).scope({
    caller,
    endpoint: { id, method: definition.method, route: definition.route },
  });
  let body: unknown;
  try {
    body = await definition.handler(scope.context, input);
  } catch (error) {
    // The error of the handler is the answer of the call. An error of a
    // dispose after it would hide it.
    await scope.dispose().catch(() => undefined);
    throw error;
  }
  await scope.dispose();

  const output = definition.output.safeParse(body);
  if (!output.success) {
    throw new InvalidOutputError(issuesOf("output", output.error));
  }
  return {
    status: definition.status,
    body: output.data as OutputOfEndpoint<E>,
  };
};

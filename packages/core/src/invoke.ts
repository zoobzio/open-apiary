import type { z } from "zod";
import type {
  AnyEndpoint,
  BodyValidators,
  Caller,
  Context,
  OutputOfEndpoint,
} from "@open-apiary/schema";
import type { Issue } from "@open-apiary/schema";
import type { Options, OutputIssue, RawInput, Result } from "./types";

import { makeContainer } from "@open-apiary/container";
import {
  DEFINITION,
  ForbiddenException,
  InvalidInputException,
  LogContract,
  operationId,
  requiresCaller,
  UnauthorizedException,
  UnsupportedMediaTypeException,
} from "@open-apiary/schema";

import { InvalidOutputError, UnhandledEndpointError } from "./error";
import { withBase } from "./providers";

/** The parts of an input, in the order the core parses them. */
const PARTS = ["path", "query", "headers", "body", "form"] as const;

/**
 * The container of a call with no container: it has no provider but the
 * log.
 */
const EMPTY = makeContainer<Context>();

/** The default authorization: the caller holds every scope of the endpoint. */
const subset = (caller: Caller, scopes: readonly string[]): boolean =>
  scopes.every((scope) => caller.scopes.includes(scope));

/** The name of each part in an issue: the `in` of an OpenAPI parameter. */
const IN = {
  path: "path",
  query: "query",
  headers: "header",
  body: "body",
  form: "form",
} as const;

/** The validators that wrap another one, which decides the shape of the value. */
const WRAPPERS = new Set([
  "optional",
  "nullable",
  "default",
  "prefault",
  "nonoptional",
  "readonly",
  "catch",
]);

/** Whether a validator takes a list, under any wrapper. */
const listed = (validator: z.ZodType): boolean => {
  const def = validator._zod.def as {
    type: string;
    innerType?: z.ZodType;
    in?: z.ZodType;
  };
  if (def.type === "array") {
    return true;
  }
  if (WRAPPERS.has(def.type) && def.innerType !== undefined) {
    return listed(def.innerType);
  }
  return def.type === "pipe" && def.in !== undefined && listed(def.in);
};

/**
 * Makes the value that the `form` validator parses, from the form of a
 * request: a `FormData`, or an object with one member for each field. A
 * form has no lists: a field repeats, or it does not. So a field whose
 * validator takes a list is always a list here, even with one value, and
 * any other field is a list only when it repeats.
 */
export const formOf = (validator: z.ZodObject, raw: unknown): unknown => {
  let fields: { [name: string]: unknown };
  if (typeof FormData !== "undefined" && raw instanceof FormData) {
    fields = {};
    for (const name of new Set(raw.keys())) {
      const values = raw.getAll(name);
      fields[name] = values.length === 1 ? values[0] : values;
    }
  } else if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
    fields = { ...raw };
  } else {
    return raw;
  }
  for (const [name, field] of Object.entries(validator.shape)) {
    const value = fields[name];
    if (value !== undefined && !Array.isArray(value) && listed(field)) {
      fields[name] = [value];
    }
  }
  return fields;
};

/**
 * Makes the JSON Pointer of a path, as a URI fragment: `["a", 0]` becomes
 * `#/a/0`, and the empty path `#`.
 */
export const pointerOf = (path: readonly PropertyKey[]): string =>
  `#${path
    .map(
      (key) =>
        `/${encodeURIComponent(String(key).replace(/~/g, "~0").replace(/\//g, "~1"))}`,
    )
    .join("")}`;

/** Turns the issues of a Zod error into pointers and details. */
const issuesOf = (error: z.ZodError): OutputIssue[] =>
  error.issues.map((issue) => ({
    pointer: pointerOf(issue.path),
    detail: issue.message,
  }));

/**
 * Parses each part of a raw input with its validator. A part with no
 * validator is left out of the result. The function parses every part before
 * it fails, so the error lists the issues of all of them. The `form`
 * validator parses what {@link formOf} makes of the form.
 *
 * @throws UnsupportedMediaTypeException when the endpoint has a `form`
 * validator and the input has no form.
 * @throws InvalidInputException when a part fails its validator.
 */
export const parseInput = (
  validators: BodyValidators,
  raw: RawInput,
): { [part: string]: unknown } => {
  const input: { [part: string]: unknown } = {};
  const issues: Issue[] = [];
  if (
    validators.form !== undefined &&
    (raw.form === undefined || raw.form === null)
  ) {
    throw new UnsupportedMediaTypeException(
      "the endpoint takes a form: a `multipart/form-data` body, or an `application/x-www-form-urlencoded` one",
    );
  }
  for (const part of PARTS) {
    const validator = validators[part];
    if (validator === undefined) {
      continue;
    }
    const value =
      part === "form"
        ? formOf(validator as z.ZodObject, raw.form)
        : (raw[part] ?? (part === "body" ? undefined : {}));
    const result = validator.safeParse(value);
    if (result.success) {
      input[part] = result.data;
    } else {
      issues.push(
        ...issuesOf(result.error).map((issue) => ({ in: IN[part], ...issue })),
      );
    }
  }
  if (issues.length > 0) {
    throw new InvalidInputException(
      { errors: issues },
      `the input is invalid —\n${issues.map((issue) => `  ${issue.in} ${issue.pointer}: ${issue.detail}`).join("\n")}`,
    );
  }
  return input;
};

/**
 * Calls one endpoint. The function checks that an endpoint that requires a
 * caller has one, checks the scopes of the caller, parses
 * each part of the input, runs the handler, and parses what the handler
 * returns with the output validator. The handler runs in one lifetime of the
 * container of the options: a per-lifetime provider that it resolves is built once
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
 * @param caller - Who calls, or `undefined` for a request with no caller.
 * @param options - The authorization function and the container.
 * @throws UnauthorizedException when the endpoint requires a caller and the
 * request has none.
 * @throws ForbiddenException when the caller lacks a scope of the endpoint.
 * @throws UnsupportedMediaTypeException when the endpoint takes a form and
 * the input has none.
 * @throws InvalidInputException when a part of the input fails its validator.
 * @throws UnhandledEndpointError when the endpoint has no handler.
 * @throws InvalidOutputError when the handler returns a value that fails the
 * output validator.
 * @throws When a per-lifetime provider fails to dispose after a handler that
 * returned.
 */
export const invoke = async <E extends AnyEndpoint>(
  endpoint: E,
  raw: RawInput,
  caller: Caller | undefined,
  options: Options = {},
): Promise<Result<OutputOfEndpoint<E>>> => {
  const definition = endpoint[DEFINITION];
  const authorize = options.authorize ?? subset;

  if (caller === undefined) {
    if (requiresCaller(definition)) {
      throw new UnauthorizedException({}, "the request has no caller");
    }
  } else if (
    definition.scopes.length > 0 &&
    !authorize(caller, definition.scopes)
  ) {
    throw new ForbiddenException(
      { scopes: [...definition.scopes] },
      `the caller lacks a scope of: ${definition.scopes.join(", ")}`,
    );
  }
  const input = parseInput(definition.input, raw);

  const id = operationId(definition);
  if (definition.handler === undefined) {
    throw new UnhandledEndpointError(id);
  }
  const container = withBase(options.container ?? EMPTY);
  const lifetime = container.lifetime({
    caller,
    endpoint: { id, method: definition.method, route: definition.route },
    log: container.root.resolve(LogContract),
  });
  let body: unknown;
  try {
    body = await definition.handler(lifetime.context, input);
  } catch (error) {
    // The error of the handler is the answer of the call. An error of a
    // dispose after it would hide it.
    await lifetime.dispose().catch(() => undefined);
    throw error;
  }
  await lifetime.dispose();

  const output = definition.output.safeParse(body);
  if (!output.success) {
    throw new InvalidOutputError(issuesOf(output.error));
  }
  return {
    status: definition.status,
    body: output.data as OutputOfEndpoint<E>,
  };
};

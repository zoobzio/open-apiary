import type {
  AnyDefinition,
  ErrorArgs,
  ErrorClass,
  ErrorOptions,
  ErrorSpec,
  Problem,
} from "./types";

import { z } from "zod";

import { BLANK_TYPE, PROBLEM, REASONS } from "./constant";

/**
 * The error that an endpoint answers with. A handler, or a service under it,
 * throws one to end the call with a status other than the success status.
 * The response is a problem details object, as RFC 9457 defines it.
 *
 * No code makes one directly: {@link defineError} makes the class of each
 * error, and the endpoint lists the classes that it may answer with in
 * `withErrors`. The core answers with a 500 for any other error.
 *
 * - `code` names the error. The core matches a thrown error to a declared
 *   class by it.
 * - `status` is the HTTP status.
 * - `title` is the summary of the error, the same at every throw.
 * - `type` is the URI reference of the problem type.
 * - `detail` says what went wrong at this throw, when the throw says it.
 * - `extensions` holds the members that the error adds to the problem.
 */
export class ApiaryError extends Error {
  readonly [PROBLEM] = true as const;
  readonly code: string;
  readonly status: number;
  readonly title: string;
  readonly type: string;
  readonly detail: string | undefined;
  readonly extensions: { readonly [member: string]: unknown };

  constructor(
    spec: ErrorSpec,
    detail?: string,
    extensions: { readonly [member: string]: unknown } = {},
  ) {
    super(detail ?? spec.title);
    this.name = new.target.name || "ApiaryError";
    this.code = spec.code;
    this.status = spec.status;
    this.title = spec.title;
    this.type = spec.type;
    this.detail = detail;
    this.extensions = extensions;
  }
}

/**
 * Whether a value is an {@link ApiaryError}. The check reads the mark and
 * not the class, so it holds for an error of a second copy of this package.
 */
export const isApiaryError = (value: unknown): value is ApiaryError => {
  return typeof value === "object" && value !== null && PROBLEM in value;
};

/**
 * Whether a value is the class of an error: what {@link defineError}
 * returns, or a subclass of it.
 */
export const isErrorClass = (value: unknown): value is ErrorSpec => {
  return (
    typeof value === "function" &&
    "code" in value &&
    typeof value.code === "string" &&
    "status" in value &&
    typeof value.status === "number"
  );
};

/**
 * Makes the class of an error. `code` names the error, and `status` is the
 * status of its response. The options set the `title`, which defaults to
 * the reason phrase of the status, the `type`, which defaults to
 * `about:blank`, and the validator of the `extensions`: the members that
 * the error adds to the problem.
 *
 * A class with no extensions takes the detail of the throw. A class with
 * extensions takes them first.
 *
 * ```ts
 * export class UserNotFound extends apiary.error("user_not_found", 404, {
 *   extensions: z.object({ id: z.uuid() }),
 * }) {}
 *
 * throw new UserNotFound({ id }, `no user with id ${id}`);
 * ```
 *
 * The response of that throw is:
 *
 * ```json
 * {
 *   "type": "about:blank",
 *   "title": "Not Found",
 *   "status": 404,
 *   "detail": "no user with id 7f…",
 *   "code": "user_not_found",
 *   "id": "7f…"
 * }
 * ```
 *
 * @param code - The name of the error, unique in an API.
 * @param status - The HTTP status, from 400 to 599.
 * @param options - The title, the type, and the validator of the extensions.
 */
export const defineError = <
  const C extends string,
  X extends z.ZodObject | undefined = undefined,
>(
  code: C,
  status: number,
  options: ErrorOptions<X> = {},
): ErrorClass<C, X> => {
  const spec = {
    code,
    status,
    title: options.title ?? REASONS[status] ?? `Status ${status}`,
    type: options.type ?? BLANK_TYPE,
    extensions: options.extensions as X,
  };
  const Defined = class extends ApiaryError {
    static readonly code = spec.code;
    static readonly status = spec.status;
    static readonly title = spec.title;
    static readonly type = spec.type;
    static readonly extensions = spec.extensions;

    constructor(...args: ErrorArgs<X>) {
      const [first, second] = args as [unknown, unknown];
      if (spec.extensions === undefined) {
        super(spec, first as string | undefined);
      } else {
        super(
          spec,
          second as string | undefined,
          (first ?? {}) as { [member: string]: unknown },
        );
      }
    }
  };
  return Defined as unknown as ErrorClass<C, X>;
};

/**
 * Makes the problem details object of an error: the members that RFC 9457
 * defines, then `code`, then the extensions. An extension never replaces a
 * member of the first two.
 *
 * @param error - The error.
 * @param extensions - The extensions to send, when the caller parsed them.
 */
export const problemOf = (
  error: Pick<ApiaryError, "code" | "status" | "title" | "type" | "detail"> & {
    readonly extensions?: { readonly [member: string]: unknown };
  },
  extensions: { readonly [member: string]: unknown } = error.extensions ?? {},
): Problem => {
  const members = {
    type: error.type,
    title: error.title,
    status: error.status,
    ...(error.detail !== undefined && { detail: error.detail }),
    code: error.code,
  };
  // The first spread sets the order, and the last one the values.
  return { ...members, ...extensions, ...members };
};

/** The validator of one issue of an invalid input. */
export const Issue = z.object({
  in: z.enum(["path", "query", "header", "body"]),
  pointer: z.string(),
  detail: z.string(),
});

/**
 * One issue of an input that fails its validator. `in` is the part of the
 * request, in the words of OpenAPI. `pointer` is the JSON Pointer of the
 * value inside the part, as a URI fragment: `#/address/zip`. `detail` says
 * what is wrong with the value.
 */
export type Issue = z.output<typeof Issue>;

/**
 * Thrown by the core when a part of the input fails its validator. The
 * status is 400. The `errors` extension lists every issue of every part.
 * An endpoint with a validator may answer with it, with no `withErrors`.
 */
export class InvalidInputError extends defineError("invalid_input", 400, {
  extensions: z.object({ errors: z.array(Issue) }),
}) {}

/**
 * Thrown by the core when the caller lacks a scope of the endpoint. The
 * status is 403. The `scopes` extension holds the scopes of the endpoint.
 * An endpoint with scopes may answer with it, with no `withErrors`. A
 * handler that refuses a caller for a reason of its own throws it too, and
 * its endpoint declares it.
 */
export class ForbiddenError extends defineError("forbidden", 403, {
  extensions: z.object({ scopes: z.array(z.string()).optional() }),
}) {}

/**
 * What the core answers with for an error that the endpoint does not
 * declare. The status is 500. The response says nothing of the cause.
 */
export class InternalError extends defineError("internal_error", 500) {}

/** A request that the endpoint cannot accept. The status is 400. */
export class BadRequestError extends defineError("bad_request", 400) {}

/**
 * A request with no caller: it has no credentials, or ones that do not
 * hold. The status is 401. The core throws it for an endpoint that requires
 * a caller, which may answer with it with no `withErrors`.
 */
export class UnauthorizedError extends defineError("unauthorized", 401) {}

/** No such resource. The status is 404. */
export class NotFoundError extends defineError("not_found", 404) {}

/** The request conflicts with the state of the resource. The status is 409. */
export class ConflictError extends defineError("conflict", 409) {}

/** The resource was here and is no more. The status is 410. */
export class GoneError extends defineError("gone", 410) {}

/** The input is well formed and cannot be processed. The status is 422. */
export class UnprocessableContentError extends defineError(
  "unprocessable_content",
  422,
) {}

/** The caller sent too many requests. The status is 429. */
export class TooManyRequestsError extends defineError(
  "too_many_requests",
  429,
) {}

/** The endpoint does not do this yet. The status is 501. */
export class NotImplementedError extends defineError("not_implemented", 501) {}

/** A server behind the API gave an answer that is no use. The status is 502. */
export class BadGatewayError extends defineError("bad_gateway", 502) {}

/** The API cannot serve the request now. The status is 503. */
export class ServiceUnavailableError extends defineError(
  "service_unavailable",
  503,
) {}

/** A server behind the API gave no answer in time. The status is 504. */
export class GatewayTimeoutError extends defineError("gateway_timeout", 504) {}

/**
 * Whether an endpoint requires a caller: it has `withAuth`, or scopes. The
 * core answers such an endpoint with a 401 for a request with no caller,
 * and the kit lists the scheme under the `security` of its operation.
 */
export const requiresCaller = (definition: AnyDefinition): boolean =>
  definition.auth || definition.scopes.length > 0;

/**
 * Lists the errors that an endpoint may answer with: `InvalidInputError`
 * when it has a validator, `UnauthorizedError` when it requires a caller,
 * `ForbiddenError` when it has scopes, then each class of `withErrors`. The core answers with these and with no other. The
 * kit documents these and the 500 of {@link InternalError}.
 */
export const errorsOf = (definition: AnyDefinition): readonly ErrorSpec[] => {
  const implicit: ErrorSpec[] = [];
  if (Object.values(definition.input).some((part) => part !== undefined)) {
    implicit.push(InvalidInputError);
  }
  if (requiresCaller(definition)) {
    implicit.push(UnauthorizedError);
  }
  if (definition.scopes.length > 0) {
    implicit.push(ForbiddenError);
  }
  const declared = new Set(definition.errors.map(({ code }) => code));
  return [
    ...implicit.filter(({ code }) => !declared.has(code)),
    ...definition.errors,
  ];
};

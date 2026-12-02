import type {
  AnyDefinition,
  ExceptionArgs,
  ExceptionClass,
  ExceptionOptions,
  ExceptionSpec,
  Problem,
} from "./types";

import { z } from "zod";

import { BLANK_TYPE, PROBLEM, REASONS } from "./constant";

/**
 * The exception that an endpoint answers with. A handler, or a provider under it,
 * throws one to end the call with a status other than the success status.
 * The response is a problem details object, as RFC 9457 defines it.
 *
 * No code makes one directly: {@link defineException} makes the class of each
 * exception, and the endpoint lists the classes that it may answer with in
 * `withExceptions`. The core answers with a 500 for any other error.
 *
 * - `code` names the exception. The core matches a thrown exception to a declared
 *   class by it.
 * - `status` is the HTTP status.
 * - `title` is the summary of the exception, the same at every throw.
 * - `type` is the URI reference of the problem type.
 * - `detail` says what went wrong at this throw, when the throw says it.
 * - `extensions` holds the members that the exception adds to the problem.
 * - `headers` holds the headers that the exception adds to the response.
 */
export class ApiaryException extends Error {
  readonly [PROBLEM] = true as const;
  readonly code: string;
  readonly status: number;
  readonly title: string;
  readonly type: string;
  readonly detail: string | undefined;
  readonly extensions: { readonly [member: string]: unknown };
  readonly headers: { readonly [name: string]: unknown };

  constructor(
    spec: ExceptionSpec,
    detail?: string,
    extensions: { readonly [member: string]: unknown } = {},
    headers: { readonly [name: string]: unknown } = {},
  ) {
    super(detail ?? spec.title);
    this.name = new.target.name || "ApiaryException";
    this.code = spec.code;
    this.status = spec.status;
    this.title = spec.title;
    this.type = spec.type;
    this.detail = detail;
    this.extensions = extensions;
    this.headers = headers;
  }
}

/**
 * Whether a value is an {@link ApiaryException}. The check reads the mark and
 * not the class, so it holds for an exception of a second copy of this package.
 */
export const isApiaryException = (value: unknown): value is ApiaryException => {
  return typeof value === "object" && value !== null && PROBLEM in value;
};

/**
 * Whether a value is the class of an exception: what {@link defineException}
 * returns, or a subclass of it.
 */
export const isExceptionClass = (value: unknown): value is ExceptionSpec => {
  return (
    typeof value === "function" &&
    "code" in value &&
    typeof value.code === "string" &&
    "status" in value &&
    typeof value.status === "number"
  );
};

/**
 * Makes the class of an exception. `code` names the exception, and `status` is the
 * status of its response. The options set the `title`, which defaults to
 * the reason phrase of the status, the `type`, which defaults to
 * `about:blank`, and the validator of the `extensions`: the members that
 * the exception adds to the problem.
 *
 * A class with no extensions takes the detail of the throw. A class with
 * extensions takes them first.
 *
 * ```ts
 * export class UserNotFound extends apiary.exception("user_not_found", 404, {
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
 * `headers` is the validator of the headers of the response, each by its
 * name in lower case. A class with headers takes them after the
 * extensions and before the detail, and the OpenAPI document lists them.
 *
 * ```ts
 * export class QuotaExceeded extends apiary.exception("quota_exceeded", 429, {
 *   headers: z.object({ "retry-after": z.string() }),
 * }) {}
 *
 * throw new QuotaExceeded({ "retry-after": "3600" }, "the quota is spent");
 * ```
 *
 * @param code - The name of the exception, unique in an API.
 * @param status - The HTTP status, from 400 to 599.
 * @param options - The title, the type, and the validators of the
 * extensions and of the headers.
 */
export const defineException = <
  const C extends string,
  X extends z.ZodObject | undefined = undefined,
  H extends z.ZodObject | undefined = undefined,
>(
  code: C,
  status: number,
  options: ExceptionOptions<X, H> = {},
): ExceptionClass<C, X, H> => {
  const spec = {
    code,
    status,
    title: options.title ?? REASONS[status] ?? `Status ${status}`,
    type: options.type ?? BLANK_TYPE,
    extensions: options.extensions as X,
    headers: options.headers as H,
  };
  const Defined = class extends ApiaryException {
    static readonly code = spec.code;
    static readonly status = spec.status;
    static readonly title = spec.title;
    static readonly type = spec.type;
    static readonly extensions = spec.extensions;
    static readonly headers = spec.headers;

    constructor(...args: ExceptionArgs<X, H>) {
      // The arguments are the extensions and the headers that the class
      // has, in that order, then the detail.
      const rest = [...args] as unknown[];
      const take = () => (rest.shift() ?? {}) as { [name: string]: unknown };
      const extensions = spec.extensions === undefined ? {} : take();
      const headers = spec.headers === undefined ? {} : take();
      super(spec, rest[0] as string | undefined, extensions, headers);
    }
  };
  return Defined as unknown as ExceptionClass<C, X, H>;
};

/**
 * Makes the problem details object of an exception: the members that RFC 9457
 * defines, then `code`, then the extensions. An extension never replaces a
 * member of the first two.
 *
 * @param exception - The exception.
 * @param extensions - The extensions to send, when the caller parsed them.
 */
export const problemOf = (
  exception: Pick<
    ApiaryException,
    "code" | "status" | "title" | "type" | "detail"
  > & {
    readonly extensions?: { readonly [member: string]: unknown };
  },
  extensions: { readonly [member: string]: unknown } = exception.extensions ??
    {},
): Problem => {
  const members = {
    type: exception.type,
    title: exception.title,
    status: exception.status,
    ...(exception.detail !== undefined && { detail: exception.detail }),
    code: exception.code,
  };
  // The first spread sets the order, and the last one the values.
  return { ...members, ...extensions, ...members };
};

/** The validator of one issue of an invalid input. */
export const Issue = z.object({
  in: z.enum(["path", "query", "header", "body", "form"]),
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
 * An endpoint with a validator may answer with it, with no `withExceptions`.
 */
export class InvalidInputException extends defineException(
  "invalid_input",
  400,
  {
    extensions: z.object({ errors: z.array(Issue) }),
  },
) {}

/**
 * Thrown by the core when the caller lacks a scope of the endpoint. The
 * status is 403. The `scopes` extension holds the scopes of the endpoint.
 * An endpoint with scopes may answer with it, with no `withExceptions`. A
 * handler that refuses a caller for a reason of its own throws it too, and
 * its endpoint declares it.
 */
export class ForbiddenException extends defineException("forbidden", 403, {
  extensions: z.object({ scopes: z.array(z.string()).optional() }),
}) {}

/**
 * What the core answers with for an error that the endpoint does not
 * declare. The status is 500. The response says nothing of the cause.
 */
export class InternalException extends defineException("internal_error", 500) {}

/** A request that the endpoint cannot accept. The status is 400. */
export class BadRequestException extends defineException("bad_request", 400) {}

/**
 * A request with no caller: it has no credentials, or ones that do not
 * hold. The status is 401. The core throws it for an endpoint that requires
 * a caller, which may answer with it with no `withExceptions`. The
 * `www-authenticate` header is the challenge: that of the throw, else the
 * `challenge` of the server.
 */
export class UnauthorizedException extends defineException(
  "unauthorized",
  401,
  {
    headers: z.object({ "www-authenticate": z.string().optional() }),
  },
) {}

/** The caller has to pay before the request is served. The status is 402. */
export class PaymentRequiredException extends defineException(
  "payment_required",
  402,
) {}

/** No such resource. The status is 404. */
export class NotFoundException extends defineException("not_found", 404) {}

/**
 * The resource does not take the method of the request. The status is 405.
 * The `allow` header lists the methods that it takes.
 */
export class MethodNotAllowedException extends defineException(
  "method_not_allowed",
  405,
  { headers: z.object({ allow: z.string() }) },
) {}

/** The endpoint has no answer in a form that the request accepts. The status is 406. */
export class NotAcceptableException extends defineException(
  "not_acceptable",
  406,
) {}

/** The request did not arrive in time. The status is 408. */
export class RequestTimeoutException extends defineException(
  "request_timeout",
  408,
) {}

/** The request conflicts with the state of the resource. The status is 409. */
export class ConflictException extends defineException("conflict", 409) {}

/** The resource was here and is no more. The status is 410. */
export class GoneException extends defineException("gone", 410) {}

/** A precondition of the request does not hold. The status is 412. */
export class PreconditionFailedException extends defineException(
  "precondition_failed",
  412,
) {}

/** The body of the request is too large. The status is 413. */
export class ContentTooLargeException extends defineException(
  "content_too_large",
  413,
) {}

/**
 * The body of the request has a media type that the endpoint does not take.
 * The status is 415. The core throws it for an endpoint with a `form`
 * validator when the request carries no form, and such an endpoint may
 * answer with it with no `withExceptions`.
 */
export class UnsupportedMediaTypeException extends defineException(
  "unsupported_media_type",
  415,
) {}

/**
 * The resource has no such range. The status is 416. The `content-range`
 * header says how long the resource is, as `bytes *\/1234`.
 */
export class RangeNotSatisfiableException extends defineException(
  "range_not_satisfiable",
  416,
  { headers: z.object({ "content-range": z.string() }) },
) {}

/** The input is well formed and cannot be processed. The status is 422. */
export class UnprocessableContentException extends defineException(
  "unprocessable_content",
  422,
) {}

/** The resource is locked. The status is 423. */
export class LockedException extends defineException("locked", 423) {}

/** The request failed because one that it depends on did. The status is 424. */
export class FailedDependencyException extends defineException(
  "failed_dependency",
  424,
) {}

/** The request has to be conditional. The status is 428. */
export class PreconditionRequiredException extends defineException(
  "precondition_required",
  428,
) {}

/**
 * The caller sent too many requests. The status is 429. The `retry-after`
 * header says when the next one may come.
 */
export class TooManyRequestsException extends defineException(
  "too_many_requests",
  429,
  { headers: z.object({ "retry-after": z.string() }) },
) {}

/** The law forbids the API to serve the resource. The status is 451. */
export class UnavailableForLegalReasonsException extends defineException(
  "unavailable_for_legal_reasons",
  451,
) {}

/** The endpoint does not do this yet. The status is 501. */
export class NotImplementedException extends defineException(
  "not_implemented",
  501,
) {}

/** A server behind the API gave an answer that is no use. The status is 502. */
export class BadGatewayException extends defineException("bad_gateway", 502) {}

/**
 * The API cannot serve the request now. The status is 503. The
 * `retry-after` header says when it may, when the throw knows.
 */
export class ServiceUnavailableException extends defineException(
  "service_unavailable",
  503,
  { headers: z.object({ "retry-after": z.string().optional() }) },
) {}

/** A server behind the API gave no answer in time. The status is 504. */
export class GatewayTimeoutException extends defineException(
  "gateway_timeout",
  504,
) {}

/** The API has no room to store what the request sends. The status is 507. */
export class InsufficientStorageException extends defineException(
  "insufficient_storage",
  507,
) {}

/**
 * Whether an endpoint requires a caller: it has `withAuth`, or scopes. The
 * core answers such an endpoint with a 401 for a request with no caller,
 * and the kit lists the scheme under the `security` of its operation.
 */
export const requiresCaller = (definition: AnyDefinition): boolean =>
  definition.auth || definition.scopes.length > 0;

/**
 * Lists the exceptions that an endpoint may answer with: `InvalidInputException`
 * when it has a validator, `UnsupportedMediaTypeException` when it takes a
 * form, `UnauthorizedException` when it requires a caller,
 * `ForbiddenException` when it has scopes, then each class of `withExceptions`. The core answers with these and with no other. The
 * kit documents these and the 500 of {@link InternalException}.
 */
export const exceptionsOf = (
  definition: AnyDefinition,
): readonly ExceptionSpec[] => {
  const implicit: ExceptionSpec[] = [];
  if (Object.values(definition.input).some((part) => part !== undefined)) {
    implicit.push(InvalidInputException);
  }
  if (definition.input.form !== undefined) {
    implicit.push(UnsupportedMediaTypeException);
  }
  if (requiresCaller(definition)) {
    implicit.push(UnauthorizedException);
  }
  if (definition.scopes.length > 0) {
    implicit.push(ForbiddenException);
  }
  const declared = new Set(definition.exceptions.map(({ code }) => code));
  return [
    ...implicit.filter(({ code }) => !declared.has(code)),
    ...definition.exceptions,
  ];
};

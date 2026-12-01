/**
 * The key that holds the definition of an endpoint. The builder stores the
 * definition under it, and the kit and the core read it from there. The key is
 * a registered symbol, so a module that loads twice still shares it.
 */
export const DEFINITION: unique symbol = Symbol.for("open-apiary.definition");

/**
 * The HTTP methods that `apiary` defines. The order is the order of the
 * OpenAPI operations under one path.
 */
export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/**
 * The success status that a method answers with when the endpoint does not
 * set one with `withStatus`.
 */
export const DEFAULT_STATUS: {
  readonly [M in (typeof METHODS)[number]]: number;
} = {
  GET: 200,
  POST: 201,
  PUT: 200,
  PATCH: 200,
  DELETE: 200,
};

/**
 * The key that marks an exception of an API. Every {@link ApiaryException} holds it,
 * so the core knows one that a second copy of this package made. The key is
 * a registered symbol, as {@link DEFINITION} is.
 */
export const PROBLEM: unique symbol = Symbol.for("open-apiary.problem");

/**
 * The media type of an exception response: a problem details object, as
 * RFC 9457 defines it.
 */
export const PROBLEM_TYPE = "application/problem+json";

/**
 * The `type` of a problem that names no type of its own. RFC 9457 gives it
 * the meaning of the status alone.
 */
export const BLANK_TYPE = "about:blank";

/**
 * The members that RFC 9457 defines, and `code`. The extensions of an exception
 * can name none of them.
 */
export const RESERVED = [
  "type",
  "title",
  "status",
  "detail",
  "instance",
  "code",
] as const;

/**
 * The reason phrase of each status. It is the default `title` of a problem
 * and the description of a response in the OpenAPI document.
 */
export const REASONS: { readonly [status: number]: string } = {
  200: "OK",
  201: "Created",
  202: "Accepted",
  204: "No Content",
  400: "Bad Request",
  401: "Unauthorized",
  402: "Payment Required",
  403: "Forbidden",
  404: "Not Found",
  405: "Method Not Allowed",
  406: "Not Acceptable",
  408: "Request Timeout",
  409: "Conflict",
  410: "Gone",
  412: "Precondition Failed",
  413: "Content Too Large",
  415: "Unsupported Media Type",
  416: "Range Not Satisfiable",
  422: "Unprocessable Content",
  423: "Locked",
  424: "Failed Dependency",
  428: "Precondition Required",
  429: "Too Many Requests",
  451: "Unavailable For Legal Reasons",
  500: "Internal Server Error",
  501: "Not Implemented",
  502: "Bad Gateway",
  503: "Service Unavailable",
  504: "Gateway Timeout",
  507: "Insufficient Storage",
};

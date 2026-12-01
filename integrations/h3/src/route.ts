import type { EventHandler, H3Event } from "h3";
import type { Apiary, Bundle, Caller, IdOf } from "open-apiary";
import type { RouteOptions } from "./types";

import {
  defineEventHandler,
  getQuery,
  getRequestHeaders,
  getRouterParams,
  readBody,
  setResponseHeaders,
  setResponseStatus,
} from "h3";

/** The methods that carry a body. */
const WITH_BODY = new Set(["POST", "PUT", "PATCH"]);

/**
 * Returns the caller of a request: `event.context.apiary.caller` when a
 * middleware set it, else `undefined`, which is a request with no caller.
 */
export const callerOf = (event: H3Event): Caller | undefined => {
  const context = event.context as { apiary?: { caller?: Caller } };
  return context.apiary?.caller;
};

/** Normalizes a path: one leading slash, no trailing slash, `""` for the root. */
export const normalize = (path: string): string => {
  const trimmed = path.trim().replace(/^\/+|\/+$/g, "");
  return trimmed === "" ? "" : `/${trimmed}`;
};

/**
 * Turns the route of an endpoint into a route of the h3 router. The route of
 * an endpoint is an OpenAPI path, with each parameter in braces. The h3
 * router marks a parameter with a colon: `/users/{id}` becomes `/users/:id`.
 * `base` goes in front.
 */
export const toH3Route = (route: string, base = ""): string => {
  const path = route
    .split("/")
    .map((segment) => {
      const param = /^\{([^{}/]+)\}$/.exec(segment);
      return param?.[1] !== undefined ? `:${param[1]}` : segment;
    })
    .join("/");
  return `${normalize(base)}${path}`;
};

/**
 * Makes the event handler of one endpoint of a service. The handler reads
 * the path parameters of the router, the query, the headers, and the body,
 * and hands them to the service with the caller of the request. What the
 * service answers becomes the response: the status and the body of the
 * endpoint, or the problem details object of an exception, as
 * `application/problem+json`. A result with no body is an empty response.
 * The service answers every error of the endpoint, so none reaches h3. An
 * error of `caller` does.
 *
 * The handler matches no route. The router that it is registered on does,
 * under the route that {@link toH3Route} makes:
 *
 * ```ts
 * const apiary = makeApiary(bundle);
 *
 * router.get("/api/users/:id", defineApiaryRoute(apiary, "getUsersById"));
 * ```
 *
 * The service loads the endpoint at the first request, so nothing of the
 * endpoint loads before.
 *
 * @param apiary - The service.
 * @param id - The operation id of the endpoint.
 * @param options - The caller of a request.
 * @throws UnknownEndpointError when the service has no endpoint with the id.
 */
export const defineApiaryRoute = <B extends Bundle>(
  apiary: Apiary<B>,
  id: IdOf<B>,
  options: RouteOptions = {},
): EventHandler => {
  const { method } = apiary.endpoint(id);
  const caller = options.caller ?? callerOf;

  return defineEventHandler(async (event) => {
    const raw = {
      path: getRouterParams(event, { decode: true }),
      query: getQuery(event),
      headers: getRequestHeaders(event),
      body: WITH_BODY.has(method) ? await readBody(event) : undefined,
    };
    const { status, body, headers } = await apiary.respond(
      id,
      raw,
      await caller(event),
    );
    setResponseStatus(event, status);
    if (headers !== undefined) {
      setResponseHeaders(event, headers);
    }
    // h3 takes `undefined` as "not handled" and moves on to the next
    // handler. An endpoint with no body, such as a 204, answers `null`.
    return body ?? null;
  });
};

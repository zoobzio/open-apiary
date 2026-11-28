import type { EventHandler, H3Event } from "h3";
import type { AnyEndpoint, Caller } from "open-apiary";
import type { RouteOptions, RouteSource } from "./types";

import {
  defineEventHandler,
  getQuery,
  getRequestHeaders,
  getRouterParams,
  readBody,
  setResponseStatus,
} from "h3";
import { ApiaryError, DEFINITION, invoke, isEndpoint } from "open-apiary";

/** The methods that carry a body. */
const WITH_BODY = new Set(["POST", "PUT", "PATCH"]);

/** The caller with no scopes, for a request that no middleware describes. */
const ANONYMOUS: Caller = { scopes: [] };

/**
 * Returns the caller of a request: `event.context.apiary.caller` when a
 * middleware set it, else the anonymous caller.
 */
export const callerOf = (event: H3Event): Caller => {
  const context = event.context as { apiary?: { caller?: Caller } };
  return context.apiary?.caller ?? ANONYMOUS;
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
 * Makes the loader of a source. An endpoint resolves to itself. A function
 * runs at the first call, and its endpoint is kept for the next ones. A load
 * that fails runs again at the next call.
 */
const loaderOf = (source: RouteSource): (() => Promise<AnyEndpoint>) => {
  if (isEndpoint(source)) {
    return () => Promise.resolve(source);
  }
  let loaded: Promise<AnyEndpoint> | undefined;
  return () => {
    loaded ??= source().then(
      (module) => module.default,
      (error: unknown) => {
        loaded = undefined;
        throw error;
      },
    );
    return loaded;
  };
};

/**
 * Makes the event handler of one endpoint. The handler reads the path
 * parameters of the router, the query, the headers, and the body, and
 * invokes the endpoint. The result becomes the response, with the status of
 * the endpoint. A result with no body is an empty response. An `ApiaryError`
 * becomes a response with its status and body. Any other error propagates
 * to h3.
 *
 * The handler matches no route. The router that it is registered on does,
 * under the route that {@link toH3Route} makes:
 *
 * ```ts
 * import getUser from "@acme/api/routes/getUsersById";
 *
 * router.get("/api/users/:id", defineApiaryRoute(getUser));
 * ```
 *
 * The source can be a function that loads the route module. The handler
 * calls it at the first request, so nothing of the endpoint loads before:
 *
 * ```ts
 * defineApiaryRoute(() => import("@acme/api/routes/getUsersById"));
 * ```
 *
 * @param source - The endpoint, or a function that loads its route module.
 * @param options - The caller and the authorization function.
 */
export const defineApiaryRoute = (
  source: RouteSource,
  options: RouteOptions = {},
): EventHandler => {
  const load = loaderOf(source);
  const caller = options.caller ?? callerOf;

  return defineEventHandler(async (event) => {
    const endpoint = await load();
    const { method } = endpoint[DEFINITION];
    const raw = {
      path: getRouterParams(event, { decode: true }),
      query: getQuery(event),
      headers: getRequestHeaders(event),
      body: WITH_BODY.has(method) ? await readBody(event) : undefined,
    };

    try {
      const { status, body } = await invoke(
        endpoint,
        raw,
        await caller(event),
        options,
      );
      setResponseStatus(event, status);
      // h3 takes `undefined` as "not handled" and moves on to the next
      // handler. An endpoint with no body, such as a 204, answers `null`.
      return body ?? null;
    } catch (error) {
      if (error instanceof ApiaryError) {
        setResponseStatus(event, error.status);
        return error.body ?? { error: error.message };
      }
      throw error;
    }
  });
};

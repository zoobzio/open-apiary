import type { H3Event } from "h3";
import type { Bundle, Caller } from "open-apiary";
import type { ApiaryHandler, HandlerOptions } from "./types";

import {
  createError,
  defineEventHandler,
  getQuery,
  getRequestHeaders,
  getRequestURL,
  readBody,
  setHeader,
  setResponseStatus,
} from "h3";
import { ApiaryError, makeApiary } from "open-apiary";

import { page } from "./docs";

/** The methods that carry a body. */
const WITH_BODY = new Set(["POST", "PUT", "PATCH"]);

/** The caller with no scopes, for a request that no middleware describes. */
const ANONYMOUS: Caller = { scopes: [] };

/** Normalizes a path: one leading slash, no trailing slash, `""` for the root. */
export const normalize = (path: string): string => {
  const trimmed = path.trim().replace(/^\/+|\/+$/g, "");
  return trimmed === "" ? "" : `/${trimmed}`;
};

/**
 * Returns the caller of a request: `event.context.apiary.caller` when a
 * middleware set it, else the anonymous caller.
 */
export const callerOf = (event: H3Event): Caller => {
  const context = event.context as { apiary?: { caller?: Caller } };
  return context.apiary?.caller ?? ANONYMOUS;
};

/**
 * The path of a request under a base. The root is `/`. The function reads
 * the full path of the request, so the answer is the same when the handler
 * is mounted with a prefix and when a router matched the whole path. A path
 * outside the base stays as it is.
 */
export const pathOf = (event: H3Event, base: string): string => {
  const { pathname } = getRequestURL(event);
  const under = pathname === base || pathname.startsWith(`${base}/`);
  const rest = under ? pathname.slice(base.length) : pathname;
  return rest === "" ? "/" : rest;
};

/**
 * Makes the event handler of a bundle. The bundle is the default export of
 * the package that `apiary build` wrote. The handler makes the service over
 * it, starts the service at the first request, and serves:
 *
 * - `GET <base>/openapi.json`, the OpenAPI document of the bundle.
 * - `GET <base>/docs`, a Scalar page over the document.
 * - Every other request under `base`, as a call of the endpoint that the
 *   method and the path match. No match is a 404. An `ApiaryError` becomes a
 *   response with its status and body. Any other error propagates to h3.
 *
 * ```ts
 * import bundle from "@acme/api";
 *
 * app.use("/api", defineApiaryHandler(bundle, { base: "/api" }));
 * ```
 *
 * @param bundle - The bundle.
 * @param options - The base path, the caller, and the served documents.
 * @throws DuplicateServiceError when two services of the bundle share an id.
 */
export const defineApiaryHandler = <B extends Bundle>(
  bundle: B,
  options: HandlerOptions = {},
): ApiaryHandler<B> => {
  const api = makeApiary(bundle, options);
  const base = normalize(options.base ?? "");
  const caller = options.caller ?? callerOf;
  const openapi =
    options.openapi === false
      ? undefined
      : normalize(options.openapi ?? "/openapi.json");
  const docs =
    options.docs === false || openapi === undefined
      ? undefined
      : normalize(options.docs ?? "/docs");

  /** The one start of the service. A start that fails runs again at the next request. */
  let ready: Promise<void> | undefined;
  const start = (): Promise<void> => {
    ready ??= api.start().catch((error: unknown) => {
      ready = undefined;
      throw error;
    });
    return ready;
  };

  const handler = defineEventHandler(async (event) => {
    const method = event.method.toUpperCase();
    const path = pathOf(event, base);

    if (method === "GET" && path === openapi) {
      return api.openapi;
    }
    if (method === "GET" && path === docs) {
      setHeader(event, "content-type", "text/html; charset=utf-8");
      return page(`${base}${openapi}`);
    }

    const matched = api.registry.match(method, path);
    if (matched === undefined) {
      throw createError({ statusCode: 404, statusMessage: "Not Found" });
    }

    await start();
    const raw = {
      path: matched.params,
      query: getQuery(event),
      headers: getRequestHeaders(event),
      body: WITH_BODY.has(method) ? await readBody(event) : undefined,
    };

    try {
      const { status, body } = await api.invoke(
        matched.id,
        raw,
        await caller(event),
      );
      setResponseStatus(event, status);
      return body;
    } catch (error) {
      if (error instanceof ApiaryError) {
        setResponseStatus(event, error.status);
        return error.body ?? { error: error.message };
      }
      throw error;
    }
  });

  return Object.assign(handler, { api });
};

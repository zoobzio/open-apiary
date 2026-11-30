import type { Router, RouterMethod } from "h3";
import type { Apiary, Bundle, IdOf } from "open-apiary";
import type { RouterOptions } from "./types";

import { createRouter, defineEventHandler, setHeader } from "h3";

import { page } from "./docs";
import { defineApiaryRoute, normalize, toH3Route } from "./route";

/**
 * Makes an h3 router over a service. The router has one route for each
 * endpoint of the service, under its method and its path. The service loads
 * an endpoint at its first request, so a server that never serves a route
 * never loads it.
 *
 * When the service holds a document, the router also serves:
 *
 * - `GET <base>/openapi.json`, the document.
 * - `GET <base>/docs`, a Scalar page over it.
 *
 * ```ts
 * import bundle from "@acme/api";
 * import document from "@acme/api/openapi.json" with { type: "json" };
 *
 * const apiary = makeApiary(bundle, { document });
 * app.use(createApiaryRouter(apiary, { base: "/api" }));
 * ```
 *
 * The router matches the whole path of a request, so it is mounted with no
 * prefix: `base` is the prefix. A request that no route takes passes to the
 * next handler of the app, so the app answers the 404.
 *
 * The function checks that a class fills every contract of the service, so
 * a server fails when it mounts the API, and not at the first request that
 * resolves an open contract.
 *
 * @param apiary - The service.
 * @param options - The base path, the caller, and the paths of the document.
 * @throws UnfilledContractsError when a contract of the service has no
 * class.
 */
export const createApiaryRouter = <B extends Bundle>(
  apiary: Apiary<B>,
  options: RouterOptions = {},
): Router => {
  apiary.check();
  const base = normalize(options.base ?? "");
  const router = createRouter();

  const { document } = apiary;

  const openapi =
    document === undefined || options.openapi === false
      ? undefined
      : normalize(options.openapi ?? "/openapi.json");
  const docs =
    openapi === undefined || options.docs === false
      ? undefined
      : normalize(options.docs ?? "/docs");

  // The document and the page go in first. A static route wins over a
  // parameter in the h3 router, so an endpoint on `/{id}` does not hide them.
  if (openapi !== undefined) {
    router.get(
      `${base}${openapi}`,
      defineEventHandler(() => document),
    );
  }
  if (openapi !== undefined && docs !== undefined) {
    router.get(
      `${base}${docs}`,
      defineEventHandler((event) => {
        setHeader(event, "content-type", "text/html; charset=utf-8");
        return page(`${base}${openapi}`);
      }),
    );
  }

  for (const entry of apiary.endpoints) {
    router.add(
      toH3Route(entry.route, base),
      defineApiaryRoute(apiary, entry.id as IdOf<B>, options),
      entry.method.toLowerCase() as RouterMethod,
    );
  }

  return router;
};

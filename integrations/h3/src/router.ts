import type { Router, RouterMethod } from "h3";
import type { Bundle } from "open-apiary";
import type { RouterOptions } from "./types";

import { createRouter, defineEventHandler, setHeader } from "h3";

import { page } from "./docs";
import { defineApiaryRoute, normalize, toH3Route } from "./route";

/**
 * Makes an h3 router over a bundle. The bundle is the default export of the
 * package that `apiary build` wrote. The router has one route for each
 * endpoint, under its method and its path. A route loads its endpoint at its
 * first request, so a server that never serves a route never loads it. This
 * is the integration for a server with no build step. A framework with one,
 * such as Nuxt, reads `manifest.json` and registers the routes itself.
 *
 * With a `document`, the router also serves:
 *
 * - `GET <base>/openapi.json`, the document.
 * - `GET <base>/docs`, a Scalar page over it.
 *
 * ```ts
 * import bundle from "@acme/api";
 * import document from "@acme/api/openapi.json" with { type: "json" };
 *
 * app.use(createApiaryRouter(bundle, { base: "/api", document }));
 * ```
 *
 * The router matches the whole path of a request, so it is mounted with no
 * prefix: `base` is the prefix. A request that no route takes passes to the
 * next handler of the app, so the app answers the 404.
 *
 * @param bundle - The bundle.
 * @param options - The base path, the caller, and the served document.
 */
export const createApiaryRouter = (
  bundle: Bundle,
  options: RouterOptions = {},
): Router => {
  const base = normalize(options.base ?? "");
  const router = createRouter();

  const openapi =
    options.document === undefined || options.openapi === false
      ? undefined
      : normalize(options.openapi ?? "/openapi.json");
  const docs =
    openapi === undefined || options.docs === false
      ? undefined
      : normalize(options.docs ?? "/docs");

  // The document and the page go in first. A static route wins over a
  // parameter in the h3 router, so an endpoint on `/{id}` does not hide them.
  if (openapi !== undefined) {
    const { document } = options;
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

  for (const entry of Object.values(bundle.endpoints)) {
    router.add(
      toH3Route(entry.route, base),
      defineApiaryRoute(entry.load, options),
      entry.method.toLowerCase() as RouterMethod,
    );
  }

  return router;
};

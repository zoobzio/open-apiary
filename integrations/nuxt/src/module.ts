import type { NuxtModule } from "@nuxt/schema";
import type { Manifest, ManifestEntry } from "open-apiary";

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

import {
  addServerHandler,
  addServerTemplate,
  createResolver,
  defineNuxtModule,
} from "@nuxt/kit";
import { normalize, toH3Route } from "@open-apiary/h3";

import { OPENAPI, OPTIONS, ROUTES } from "./constant";

/**
 * The options of the Nuxt module.
 *
 * - `package` names the package that `apiary build` produced. The module
 *   reads its `manifest.json` at build time and imports one of its route
 *   modules in each server handler.
 * - `base` is the path that the API mounts at. Defaults to `/api`.
 *
 * ```ts
 * export default defineNuxtConfig({
 *   modules: ["@open-apiary/nuxt"],
 *   openApiary: { package: "@acme/api", base: "/api" },
 * });
 * ```
 */
export interface ModuleOptions {
  package?: string;
  base?: string;
}

/** One server handler that the module registers for an endpoint. */
export interface RouteHandler {
  /** The operation id of the endpoint. */
  id: string;

  /** The route of the Nitro router, under the base. */
  route: string;

  /** The method, in lower case. */
  method: Lowercase<ManifestEntry["method"]>;

  /** The name of the virtual module that holds the handler. */
  handler: string;

  /** The import specifier of the route module of the package. */
  module: string;
}

/** Normalizes a base path: one leading slash, no trailing slash, `""` for the root. */
export const normalizeBase = (base: string): string => normalize(base);

/**
 * Makes the server handlers of a manifest: one for each endpoint, in the
 * order of the manifest. The route of an endpoint becomes a route of the
 * Nitro router under the base, so `/users/{id}` under `/api` is
 * `/api/users/:id`.
 *
 * @param manifest - The manifest of the package.
 * @param pkg - The name of the package.
 * @param base - The normalized base.
 */
export const routesOf = (
  manifest: Manifest,
  pkg: string,
  base: string,
): RouteHandler[] =>
  manifest.endpoints.map((entry) => ({
    id: entry.id,
    route: toH3Route(entry.route, base),
    method: entry.method.toLowerCase() as RouteHandler["method"],
    handler: `${ROUTES}/${entry.id}.mjs`,
    module: `${pkg}/routes/${entry.id}`,
  }));

/**
 * Makes the source of the virtual module of one route. The module imports
 * one route module of the package and wraps its endpoint, so the chunk that
 * Nitro makes for the handler holds that endpoint and what it imports, and
 * nothing of the other endpoints.
 *
 * @param module - The import specifier of the route module.
 * @param runtime - The path of the runtime module that makes the handler.
 */
export const routeSource = (module: string, runtime: string): string =>
  [
    `import { defineApiaryRoute } from ${JSON.stringify(runtime)};`,
    `import endpoint from ${JSON.stringify(module)};`,
    "",
    "export default defineApiaryRoute(endpoint);",
    "",
  ].join("\n");

/**
 * Resolves a file of the package from the root of the app. The package lists
 * the file in its `exports`.
 *
 * @throws When the package or the file does not resolve.
 */
const resolveFile = (pkg: string, file: string, root: string): string => {
  const require = createRequire(join(root, "package.json"));
  try {
    return require.resolve(`${pkg}/${file}`);
  } catch (cause) {
    throw new Error(
      `@open-apiary/nuxt: cannot resolve \`${pkg}/${file}\` from ${root}. Run \`apiary build\` in the package, and list \`./${file}\` in its \`exports\`.`,
      { cause },
    );
  }
};

/** Reads the manifest of a package. */
const readManifest = (path: string): Manifest => {
  const manifest: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (
    typeof manifest !== "object" ||
    manifest === null ||
    !Array.isArray((manifest as { endpoints?: unknown }).endpoints)
  ) {
    throw new Error(`@open-apiary/nuxt: ${path} is not a manifest`);
  }
  return manifest as Manifest;
};

/**
 * The Nuxt module for open-apiary. The module mounts a package that
 * `apiary build` produced under `base`. It reads the manifest of the package
 * at build time and registers one lazy server handler for each endpoint,
 * under its method and its route. Nitro routes a request to the handler and
 * loads the chunk of the handler at the first request, so each route holds
 * its own endpoint and no other. Three more handlers complete the API:
 *
 * - `GET <base>/openapi.json` is the OpenAPI document of the package.
 * - `GET <base>/docs` is a Scalar page over the document.
 * - `<base>/**` answers 404 for a request that no endpoint takes. The module
 *   leaves it out when the base is the root.
 *
 * The caller comes from `event.context.apiary.caller`. A server middleware
 * sets it from the request. Without one, the caller has no scopes.
 */
const module: NuxtModule<ModuleOptions> = defineNuxtModule<ModuleOptions>({
  meta: { name: "@open-apiary/nuxt", configKey: "openApiary" },
  defaults: { base: "/api" },
  setup: (options, nuxt) => {
    if (typeof options.package !== "string" || options.package === "") {
      throw new Error(
        "@open-apiary/nuxt: `package` names the package that `apiary build` produced",
      );
    }
    const resolver = createResolver(import.meta.url);
    const base = normalizeBase(options.base ?? "/api");
    const pkg = options.package;
    const root = nuxt.options.rootDir;

    const manifest = readManifest(resolveFile(pkg, "manifest.json", root));
    const openapi = resolveFile(pkg, "openapi.json", root);

    addServerTemplate({
      filename: OPTIONS,
      getContents: () => `export const base = ${JSON.stringify(base)};\n`,
    });
    // The document is read when Nitro builds, so a rebuild of the package
    // reaches the next build of the server.
    addServerTemplate({
      filename: OPENAPI,
      getContents: () => `export default ${readFileSync(openapi, "utf8")};\n`,
    });

    addServerHandler({
      route: `${base}/openapi.json`,
      method: "get",
      lazy: true,
      handler: resolver.resolve("./runtime/openapi"),
    });
    addServerHandler({
      route: `${base}/docs`,
      method: "get",
      lazy: true,
      handler: resolver.resolve("./runtime/docs"),
    });

    const runtime = resolver.resolve("./runtime/route");
    for (const route of routesOf(manifest, pkg, base)) {
      addServerTemplate({
        filename: route.handler,
        getContents: () => routeSource(route.module, runtime),
      });
      addServerHandler({
        route: route.route,
        method: route.method,
        lazy: true,
        handler: route.handler,
      });
    }

    // Nitro prefers a route of an endpoint over this one, so it takes only
    // what no endpoint does. At the root it would take the pages of the
    // app, so the module leaves it out there.
    if (base !== "") {
      addServerHandler({
        route: `${base}/**`,
        lazy: true,
        handler: resolver.resolve("./runtime/missing"),
      });
    }
  },
});

export default module;

import type { NuxtModule } from "@nuxt/schema";
import type { NitroTypes } from "nitropack/types";
import type { RouteOptions } from "@open-apiary/h3";
import type { ApiaryOptions, Manifest, ManifestEntry } from "open-apiary";

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

import {
  addServerHandler,
  addServerTemplate,
  createResolver,
  defineNuxtModule,
  resolveAlias,
} from "@nuxt/kit";
import { normalize, toH3Route } from "@open-apiary/h3";

import { ENGINE, OPENAPI, OPTIONS, ROUTES } from "./constant";

/**
 * The options of the Nuxt module.
 *
 * - `package` names the package that `apiary build` produced. The module
 *   reads its `manifest.json` at build time and makes one engine over its
 *   route modules.
 * - `base` is the path that the API mounts at. Defaults to `/api`.
 *
 * ```ts
 * export default defineNuxtConfig({
 *   modules: ["@open-apiary/nuxt"],
 *   openApiary: { package: "@acme/api", base: "/api" },
 * });
 * ```
 *
 * - `server` names a file of the app whose default export is the
 *   {@link ServerOptions}: what a config cannot hold, because it is code.
 *   The path is relative to the root of the app, or starts with an alias of
 *   it, as `~~/server/apiary`.
 *
 * The app registers no provider: the package holds the classes of the API
 * and of its presets, under its `providers/`.
 */
export interface ModuleOptions {
  package?: string;
  base?: string;
  server?: string;
}

/**
 * What the file under `server` exports by default: the options of the
 * engine, and the caller of a request.
 *
 * - `caller` builds the caller of a request to an endpoint, or returns
 *   `undefined` for a request with none. It runs for a request that an
 *   endpoint takes, and for no other request of the app. Without it, the
 *   caller is `event.context.apiary.caller`.
 * - `challenge` is the `WWW-Authenticate` of a 401.
 * - `authorize` decides whether a caller may call an endpoint with scopes.
 * - `onError` takes each error that the engine answers with a 500 for.
 *
 * ```ts
 * // server/apiary.ts
 * import type { ServerOptions } from "@open-apiary/nuxt";
 *
 * export default {
 *   challenge: "Bearer",
 *   caller: (event) => callerOf(event),
 * } satisfies ServerOptions;
 * ```
 */
export interface ServerOptions
  extends
    Pick<ApiaryOptions, "authorize" | "challenge" | "onError">,
    RouteOptions {}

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

/** The type of what one endpoint answers, for the `InternalApi` of Nitro. */
export interface RouteType {
  /** The route of the Nitro router, under the base. */
  route: string;

  /** The method, in lower case. */
  method: RouteHandler["method"];

  /** The type, as source. */
  type: string;
}

/**
 * Makes the type of what each endpoint answers, for the `InternalApi` of
 * Nitro, in the order of the manifest. Each type reads the body of the
 * response with the status of the endpoint from the types of the OpenAPI
 * document of the package, `<package>/openapi`. An endpoint that answers
 * with no JSON body has `undefined`. With the types, `$fetch` and
 * `useFetch` know what a route of the API answers.
 *
 * @param manifest - The manifest of the package.
 * @param pkg - The name of the package.
 * @param base - The normalized base.
 */
export const typesOf = (
  manifest: Manifest,
  pkg: string,
  base: string,
): RouteType[] => {
  const operations = `import(${JSON.stringify(`${pkg}/openapi`)}).operations`;
  return manifest.endpoints.map((entry) => ({
    route: toH3Route(entry.route, base),
    method: entry.method.toLowerCase() as RouteHandler["method"],
    type: `${operations}[${JSON.stringify(entry.id)}]["responses"][${entry.status}] extends { content: { "application/json": infer Body } } ? Body : undefined`,
  }));
};

/**
 * Makes the source of the virtual module of the engine. The module makes
 * one `Apiary` engine over a bundle that it writes from the manifest: the
 * data of each endpoint, and a `load` that imports the route module of the
 * package. Each import is dynamic and names one route module, so Nitro
 * makes a chunk for each endpoint, and the engine loads a chunk at the
 * first request to its route. The module does not import the entry of the
 * package. When the manifest lists providers, the module imports the
 * providers module of the package and hands it over in the bundle, so the
 * engine holds the classes that the package and its presets ship. When the
 * manifest lists contracts, the module hands their keys over too, and
 * checks that a class fills each one: the server fails when it makes the
 * engine, with every open contract, and not at the first resolve of one.
 *
 *
 * The module also exports `options`: the default export of the server file
 * of the app, or an empty object without one. The engine takes it, and so
 * does the handler of each route, for the caller.
 *
 * @param manifest - The manifest of the package.
 * @param pkg - The name of the package.
 * @param runtime - The path of the runtime module that makes the engine.
 * @param server - The path of the server file of the app, when it has one.
 */
export const engineSource = (
  manifest: Manifest,
  pkg: string,
  runtime: string,
  server?: string,
): string => {
  const lines = [
    `import { makeApiary } from ${JSON.stringify(runtime)};`,
    ...(manifest.providers === undefined
      ? []
      : [`import shipped from ${JSON.stringify(`${pkg}/providers`)};`]),
    ...(server === undefined
      ? []
      : [`import server from ${JSON.stringify(server)};`]),
    "",
    `export const options = ${server === undefined ? "{}" : "server"};`,
    "",
    "export const apiary = makeApiary({",
    "  endpoints: {",
  ];
  for (const entry of manifest.endpoints) {
    const { id, method, route, status, scopes, tags } = entry;
    const data = { id, method, route, status, scopes, tags };
    lines.push(`    ${JSON.stringify(id)}: {`);
    for (const [key, value] of Object.entries(data)) {
      lines.push(`      ${key}: ${JSON.stringify(value)},`);
    }
    lines.push(
      `      load: () => import(${JSON.stringify(`${pkg}/routes/${id}`)}),`,
    );
    lines.push("    },");
  }
  lines.push("  },");
  if (manifest.providers !== undefined) {
    lines.push("  providers: shipped,");
  }
  if (manifest.contracts !== undefined) {
    lines.push(`  contracts: ${JSON.stringify(manifest.contracts)},`);
  }
  lines.push("}, options);", "");
  if (manifest.contracts !== undefined) {
    lines.push("apiary.check();", "");
  }
  return lines.join("\n");
};

/**
 * Makes the source of the virtual module of one route. The module takes the
 * engine and its options, and makes the handler of one endpoint of it.
 *
 * @param id - The operation id of the endpoint.
 * @param runtime - The path of the runtime module that makes the handler.
 */
export const routeSource = (id: string, runtime: string): string =>
  [
    `import { defineApiaryRoute } from ${JSON.stringify(runtime)};`,
    `import { apiary, options } from ${JSON.stringify(ENGINE)};`,
    "",
    `export default defineApiaryRoute(apiary, ${JSON.stringify(id)}, options);`,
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
 * at build time, makes one `Apiary` engine over its route modules, and
 * registers one lazy server handler for each endpoint, under its method and
 * its route. Nitro routes a request to the handler, and the engine loads
 * the chunk of the endpoint at the first request, so a route loads its own
 * endpoint and no other. Three more handlers complete the API:
 *
 * - `GET <base>/openapi.json` is the OpenAPI document of the package.
 * - `GET <base>/docs` is a Scalar page over the document.
 * - `<base>/**` answers 404 for a request that no endpoint takes. The module
 *   leaves it out when the base is the root.
 *
 * When the package ships the types of its document, the module also types
 * each route for Nitro, so `$fetch` and `useFetch` know what it answers.
 *
 * The caller comes from the `caller` of the server file of the app, which
 * runs for a request to an endpoint. Without one it comes from
 * `event.context.apiary.caller`, which a server middleware sets. A request
 * that neither describes has no caller.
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

    if (
      options.server !== undefined &&
      (typeof options.server !== "string" || options.server === "")
    ) {
      throw new Error(
        "@open-apiary/nuxt: `server` names the file that exports the options of the server",
      );
    }
    const server =
      options.server === undefined
        ? undefined
        : resolve(root, resolveAlias(options.server, nuxt.options.alias));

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

    const engine = resolver.resolve("./runtime/engine");
    addServerTemplate({
      filename: ENGINE,
      getContents: () => engineSource(manifest, pkg, engine, server),
    });

    const runtime = resolver.resolve("./runtime/route");
    for (const route of routesOf(manifest, pkg, base)) {
      addServerTemplate({
        filename: route.handler,
        getContents: () => routeSource(route.id, runtime),
      });
      addServerHandler({
        route: route.route,
        method: route.method,
        lazy: true,
        handler: route.handler,
      });
    }

    // Nitro types a route from the handler that the module registers for
    // it, and the handler is a virtual module, which has no type. The types
    // of the document take its place. A package of an earlier build has
    // none, and its routes stay as Nitro types them.
    if (existsSync(join(dirname(openapi), "openapi.d.ts"))) {
      const types = typesOf(manifest, pkg, base);
      nuxt.hook("nitro:init", (nitro) => {
        nitro.hooks.hook("types:extend", ({ routes }: NitroTypes) => {
          for (const { route, method, type } of types) {
            (routes[route] ??= {})[method] = [type];
          }
          // Nitro matches a path with a parameter to its route and to the
          // catch-all together, and then knows the type of neither. The
          // catch-all answers 404 and has no type to give.
          delete routes[`${base}/**`];
        });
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

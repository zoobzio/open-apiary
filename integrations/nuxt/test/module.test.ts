import type { Manifest } from "open-apiary";
import type { ModuleOptions } from "../src/module";

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const kit = vi.hoisted(() => ({
  addServerHandler: vi.fn(),
  addServerTemplate: vi.fn(),
  createResolver: vi.fn(() => ({ resolve: (p: string) => `/resolved/${p}` })),
  resolveAlias: vi.fn((path: string, alias: Record<string, string>) => {
    for (const [key, to] of Object.entries(alias)) {
      if (path === key || path.startsWith(`${key}/`)) {
        return `${to}${path.slice(key.length)}`;
      }
    }
    return path;
  }),
}));

vi.mock("@nuxt/kit", () => ({
  defineNuxtModule: (def: unknown) => def,
  ...kit,
}));

import module, {
  engineSource,
  normalizeBase,
  routeSource,
  routesOf,
  typesOf,
} from "../src/module";

/** The definition that the mocked `defineNuxtModule` hands back. */
interface ModuleDef {
  meta: { name: string; configKey: string };
  defaults: ModuleOptions;
  setup: (options: ModuleOptions, nuxt: unknown) => void;
}
const mod = module as unknown as ModuleDef;

/** The manifest of the package of the tests. */
const MANIFEST: Manifest = {
  endpoints: [
    {
      id: "getHealth",
      method: "GET",
      route: "/health",
      status: 200,
      scopes: [],
      tags: [],
    },
    {
      id: "getUsersById",
      method: "GET",
      route: "/users/{id}",
      status: 200,
      scopes: ["users:read"],
      tags: ["users"],
    },
    {
      id: "postUsers",
      method: "POST",
      route: "/users",
      status: 201,
      scopes: ["users:write"],
      tags: ["users"],
    },
  ],
};

/** The OpenAPI document of the package of the tests. */
const DOCUMENT = { openapi: "3.1.0", paths: {} };

/**
 * The root of an app with packages under `node_modules`, as `apiary build`
 * would leave them:
 *
 * - `@acme/api` has a manifest, a document, and the types of the document.
 * - `@acme/untyped` has no types: a build of an earlier kit wrote it.
 * - `@acme/unbuilt` exports both, and has neither.
 * - `@acme/broken` has a manifest that is not one.
 */
const ROOT = mkdtempSync(join(tmpdir(), "open-apiary-nuxt-"));

const install = (name: string, files: Record<string, string>): void => {
  const dir = join(ROOT, "node_modules", name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({
      name,
      type: "module",
      exports: {
        "./manifest.json": "./manifest.json",
        "./openapi.json": "./openapi.json",
      },
    }),
  );
  for (const [file, text] of Object.entries(files)) {
    writeFileSync(join(dir, file), text);
  }
};

install("@acme/api", {
  "manifest.json": JSON.stringify(MANIFEST),
  "openapi.json": JSON.stringify(DOCUMENT),
  "openapi.d.ts": "export interface operations {}\n",
});
install("@acme/untyped", {
  "manifest.json": JSON.stringify(MANIFEST),
  "openapi.json": JSON.stringify(DOCUMENT),
});
install("@acme/unbuilt", {});
install("@acme/broken", {
  "manifest.json": JSON.stringify({ routes: [] }),
  "openapi.json": JSON.stringify(DOCUMENT),
});

afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

/** A stand-in for the Nuxt instance. The module reads the root of the app. */
const nuxt = {
  options: { rootDir: ROOT, alias: { "~~": ROOT } },
  hook: vi.fn(),
};

/** The types of the routes of Nitro, as the hook of the module receives them. */
type Routes = Record<string, Record<string, string[]>>;

/**
 * Runs what the module hooks into Nitro over the types of its routes, and
 * returns them.
 */
const extend = (routes: Routes): Routes => {
  const [name, init] = nuxt.hook.mock.calls[0]!;
  expect(name).toBe("nitro:init");
  const hook = vi.fn();
  init({ hooks: { hook } });
  const [event, run] = hook.mock.calls[0]!;
  expect(event).toBe("types:extend");
  run({ routes });
  return routes;
};

/** The registered server template with the filename, or `undefined`. */
const template = (filename: string) => {
  return kit.addServerTemplate.mock.calls
    .map((call): { filename: string; getContents: () => string } => call[0])
    .find((entry) => entry.filename === filename);
};

/** The registered server handlers, as `[route, method, handler]`. */
const handlers = () => {
  return kit.addServerHandler.mock.calls.map(
    (call): [string, string | undefined, string] => [
      call[0].route,
      call[0].method,
      call[0].handler,
    ],
  );
};

describe("normalizeBase", () => {
  it("keeps a clean base as it is", () => {
    expect(normalizeBase("/api")).toBe("/api");
    expect(normalizeBase("/v1/api")).toBe("/v1/api");
  });

  it("adds the leading slash and drops the trailing one", () => {
    expect(normalizeBase("api")).toBe("/api");
    expect(normalizeBase("api/")).toBe("/api");
    expect(normalizeBase("/api/")).toBe("/api");
    expect(normalizeBase("//api//")).toBe("/api");
  });

  it("ignores surrounding whitespace", () => {
    expect(normalizeBase("  /api ")).toBe("/api");
  });

  it("normalizes the root to an empty string", () => {
    expect(normalizeBase("/")).toBe("");
    expect(normalizeBase("")).toBe("");
    expect(normalizeBase("   ")).toBe("");
  });
});

describe("routesOf", () => {
  it("makes one handler for each endpoint, in the order of the manifest", () => {
    expect(routesOf(MANIFEST, "@acme/api", "/api")).toEqual([
      {
        id: "getHealth",
        route: "/api/health",
        method: "get",
        handler: "#open-apiary/routes/getHealth.mjs",
        module: "@acme/api/routes/getHealth",
      },
      {
        id: "getUsersById",
        route: "/api/users/:id",
        method: "get",
        handler: "#open-apiary/routes/getUsersById.mjs",
        module: "@acme/api/routes/getUsersById",
      },
      {
        id: "postUsers",
        route: "/api/users",
        method: "post",
        handler: "#open-apiary/routes/postUsers.mjs",
        module: "@acme/api/routes/postUsers",
      },
    ]);
  });

  it("puts the routes at the root for an empty base", () => {
    expect(
      routesOf(MANIFEST, "@acme/api", "").map((route) => route.route),
    ).toEqual(["/health", "/users/:id", "/users"]);
  });

  it("makes nothing for an empty manifest", () => {
    expect(routesOf({ endpoints: [] }, "@acme/api", "/api")).toEqual([]);
  });
});

describe("typesOf", () => {
  it("reads what each endpoint answers from the types of the document", () => {
    expect(typesOf(MANIFEST, "@acme/api", "/api")).toEqual([
      {
        route: "/api/health",
        method: "get",
        type: 'import("@acme/api/openapi").operations["getHealth"]["responses"][200] extends { content: { "application/json": infer Body } } ? Body : undefined',
      },
      {
        route: "/api/users/:id",
        method: "get",
        type: 'import("@acme/api/openapi").operations["getUsersById"]["responses"][200] extends { content: { "application/json": infer Body } } ? Body : undefined',
      },
      {
        route: "/api/users",
        method: "post",
        type: 'import("@acme/api/openapi").operations["postUsers"]["responses"][201] extends { content: { "application/json": infer Body } } ? Body : undefined',
      },
    ]);
  });

  it("makes nothing for an empty manifest", () => {
    expect(typesOf({ endpoints: [] }, "@acme/api", "/api")).toEqual([]);
  });
});

describe("engineSource", () => {
  it("makes one engine over the data and the route module of each endpoint", () => {
    const one: Manifest = { endpoints: [MANIFEST.endpoints[1]!] };
    expect(engineSource(one, "@acme/api", "/rt/engine")).toBe(
      [
        'import { makeApiary } from "/rt/engine";',
        "",
        "export const options = {};",
        "",
        "export const apiary = makeApiary({",
        "  endpoints: {",
        '    "getUsersById": {',
        '      id: "getUsersById",',
        '      method: "GET",',
        '      route: "/users/{id}",',
        "      status: 200,",
        '      scopes: ["users:read"],',
        '      tags: ["users"],',
        '      load: () => import("@acme/api/routes/getUsersById"),',
        "    },",
        "  },",
        "}, options);",
        "",
      ].join("\n"),
    );
  });

  it("hands over the providers module of a package whose manifest lists providers", () => {
    const shipped: Manifest = { endpoints: [], providers: ["clock"] };
    expect(engineSource(shipped, "@acme/api", "/rt/engine")).toBe(
      [
        'import { makeApiary } from "/rt/engine";',
        'import shipped from "@acme/api/providers";',
        "",
        "export const options = {};",
        "",
        "export const apiary = makeApiary({",
        "  endpoints: {",
        "  },",
        "  providers: shipped,",
        "}, options);",
        "",
      ].join("\n"),
    );
  });

  it("imports each route module with a dynamic import, and not the entry of the package", () => {
    const source = engineSource(MANIFEST, "@acme/api", "/rt/engine");
    expect(source.match(/import\("@acme\/api\/routes\/\w+"\)/g)).toHaveLength(
      3,
    );
    expect(source).not.toContain('"@acme/api"');
    expect(source).not.toMatch(/^import .* from "@acme/m);
  });

  it("hands over the keys of the contracts, and checks that a class fills each one", () => {
    const declared: Manifest = {
      endpoints: [],
      providers: ["clock"],
      contracts: ["clock", "users"],
    };
    expect(engineSource(declared, "@acme/api", "/rt/engine")).toBe(
      [
        'import { makeApiary } from "/rt/engine";',
        'import shipped from "@acme/api/providers";',
        "",
        "export const options = {};",
        "",
        "export const apiary = makeApiary({",
        "  endpoints: {",
        "  },",
        "  providers: shipped,",
        '  contracts: ["clock","users"],',
        "}, options);",
        "",
        "apiary.check();",
        "",
      ].join("\n"),
    );
  });

  it("makes an engine with no endpoints for an empty manifest", () => {
    expect(
      engineSource({ endpoints: [] }, "@acme/api", "/rt/engine"),
    ).toContain("makeApiary({\n  endpoints: {\n  },\n}, options);");
  });

  it("takes the options from the server file of the app, when it has one", () => {
    expect(
      engineSource({ endpoints: [] }, "@acme/api", "/rt/engine", "/app/apiary"),
    ).toBe(
      [
        'import { makeApiary } from "/rt/engine";',
        'import server from "/app/apiary";',
        "",
        "export const options = server;",
        "",
        "export const apiary = makeApiary({",
        "  endpoints: {",
        "  },",
        "}, options);",
        "",
      ].join("\n"),
    );
  });
});

describe("routeSource", () => {
  it("takes the engine and makes the handler of one endpoint", () => {
    expect(routeSource("getHealth", "/rt/route")).toBe(
      [
        'import { defineApiaryRoute } from "/rt/route";',
        'import { apiary, options } from "#open-apiary/engine";',
        "",
        'export default defineApiaryRoute(apiary, "getHealth", options);',
        "",
      ].join("\n"),
    );
  });

  it("escapes the id", () => {
    expect(routeSource('a"b', "/rt/route")).toContain(
      'defineApiaryRoute(apiary, "a\\"b", options);',
    );
  });
});

describe("the module", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("has the expected meta and defaults", () => {
    expect(mod.meta).toEqual({
      name: "@open-apiary/nuxt",
      configKey: "openApiary",
    });
    expect(mod.defaults).toEqual({ base: "/api" });
  });

  it("requires the package name", () => {
    expect(() => mod.setup({}, nuxt)).toThrow(/`package` names the package/);
    expect(() => mod.setup({ package: "" }, nuxt)).toThrow(
      /`package` names the package/,
    );
    expect(() => mod.setup({ package: 1 as unknown as string }, nuxt)).toThrow(
      /`package` names the package/,
    );
    expect(kit.addServerTemplate).not.toHaveBeenCalled();
    expect(kit.addServerHandler).not.toHaveBeenCalled();
  });

  it("rejects a package that does not resolve from the app", () => {
    expect(() => mod.setup({ package: "@acme/absent" }, nuxt)).toThrow(
      /cannot resolve `@acme\/absent\/manifest\.json`/,
    );
    expect(kit.addServerHandler).not.toHaveBeenCalled();
  });

  it("rejects a package that was not built, and says what to do", () => {
    expect(() => mod.setup({ package: "@acme/unbuilt" }, nuxt)).toThrow(
      /Run `apiary build` in the package, and list `\.\/manifest\.json` in its `exports`/,
    );
  });

  it("rejects a manifest that is not one", () => {
    expect(() => mod.setup({ package: "@acme/broken" }, nuxt)).toThrow(
      /is not a manifest/,
    );
    expect(kit.addServerHandler).not.toHaveBeenCalled();
  });

  it("registers one lazy handler for each endpoint, under its method and route", () => {
    mod.setup({ package: "@acme/api", base: "/api" }, nuxt);
    expect(handlers()).toEqual([
      ["/api/openapi.json", "get", "/resolved/./runtime/openapi"],
      ["/api/docs", "get", "/resolved/./runtime/docs"],
      ["/api/health", "get", "#open-apiary/routes/getHealth.mjs"],
      ["/api/users/:id", "get", "#open-apiary/routes/getUsersById.mjs"],
      ["/api/users", "post", "#open-apiary/routes/postUsers.mjs"],
      ["/api/**", undefined, "/resolved/./runtime/missing"],
    ]);
    for (const [options] of kit.addServerHandler.mock.calls) {
      expect(options.lazy).toBe(true);
    }
  });

  it("writes one virtual module for each route, over the engine", () => {
    mod.setup({ package: "@acme/api", base: "/api" }, nuxt);
    for (const id of ["getHealth", "getUsersById", "postUsers"]) {
      expect(template(`#open-apiary/routes/${id}.mjs`)!.getContents()).toBe(
        routeSource(id, "/resolved/./runtime/route"),
      );
    }
  });

  it("writes one virtual module for the engine, over the manifest", () => {
    mod.setup({ package: "@acme/api", base: "/api" }, nuxt);
    expect(template("#open-apiary/engine")!.getContents()).toBe(
      engineSource(MANIFEST, "@acme/api", "/resolved/./runtime/engine"),
    );
  });

  it("hands the server file of the app to the engine, from an alias or from the root", () => {
    for (const server of ["~~/server/apiary", "server/apiary"]) {
      vi.clearAllMocks();
      mod.setup({ package: "@acme/api", server }, nuxt);
      expect(template("#open-apiary/engine")!.getContents()).toBe(
        engineSource(
          MANIFEST,
          "@acme/api",
          "/resolved/./runtime/engine",
          join(ROOT, "server", "apiary"),
        ),
      );
    }
  });

  it("rejects a server file that is not a path", () => {
    for (const server of ["", 1 as unknown as string]) {
      expect(() => mod.setup({ package: "@acme/api", server }, nuxt)).toThrow(
        /`server` names the file/,
      );
    }
    expect(kit.addServerHandler).not.toHaveBeenCalled();
  });

  it("imports the package in the module of the engine alone", () => {
    mod.setup({ package: "@acme/api", base: "/api" }, nuxt);
    const importing = kit.addServerTemplate.mock.calls
      .map((call): { filename: string; getContents: () => string } => call[0])
      .filter((entry) => entry.getContents().includes('"@acme/api'))
      .map((entry) => entry.filename);
    expect(importing).toEqual(["#open-apiary/engine"]);
  });

  it("writes an options template that holds the base", () => {
    mod.setup({ package: "@acme/api", base: "/api" }, nuxt);
    expect(template("#open-apiary/options")!.getContents()).toBe(
      'export const base = "/api";\n',
    );
  });

  it("writes a document template that holds the document of the package", () => {
    mod.setup({ package: "@acme/api", base: "/api" }, nuxt);
    expect(template("#open-apiary/openapi")!.getContents()).toBe(
      `export default ${JSON.stringify(DOCUMENT)};\n`,
    );
  });

  it("types each route for Nitro from the types of the document", () => {
    mod.setup({ package: "@acme/api", base: "/api" }, nuxt);
    const routes = extend({
      "/api/health": { get: ["any"] },
      "/api/users": { get: ["Theirs"], post: ["any"] },
      "/api/**": { default: ["any"] },
      "/other": { get: ["Other"] },
    });
    expect(routes["/api/health"]!.get).toEqual([
      expect.stringContaining('operations["getHealth"]["responses"][200]'),
    ]);
    expect(routes["/api/users/:id"]!.get).toEqual([
      expect.stringContaining('operations["getUsersById"]'),
    ]);
    expect(routes["/api/users"]).toEqual({
      get: ["Theirs"],
      post: [expect.stringContaining('operations["postUsers"]')],
    });
    expect(routes["/other"]).toEqual({ get: ["Other"] });
  });

  it("drops the type of the catch-all, which hides the type of a route with a parameter", () => {
    mod.setup({ package: "@acme/api", base: "/api" }, nuxt);
    expect(extend({ "/api/**": { default: ["any"] } })).not.toHaveProperty(
      "/api/**",
    );
  });

  it("leaves the types of the routes to Nitro for a package with no types", () => {
    mod.setup({ package: "@acme/untyped", base: "/api" }, nuxt);
    expect(nuxt.hook).not.toHaveBeenCalled();
  });

  it("falls back to /api when no base is given", () => {
    mod.setup({ package: "@acme/api" }, nuxt);
    expect(handlers().map(([route]) => route)).toEqual([
      "/api/openapi.json",
      "/api/docs",
      "/api/health",
      "/api/users/:id",
      "/api/users",
      "/api/**",
    ]);
    expect(template("#open-apiary/options")!.getContents()).toContain('"/api"');
  });

  it("normalizes a base without the leading slash or with a trailing one", () => {
    for (const base of ["api/", "/api/", "api"]) {
      vi.clearAllMocks();
      mod.setup({ package: "@acme/api", base }, nuxt);
      expect(handlers()[2]?.[0]).toBe("/api/health");
      expect(template("#open-apiary/options")!.getContents()).toBe(
        'export const base = "/api";\n',
      );
    }
  });

  it("mounts at the root when the base is a slash, with no catch-all over the pages", () => {
    mod.setup({ package: "@acme/api", base: "/" }, nuxt);
    expect(handlers().map(([route]) => route)).toEqual([
      "/openapi.json",
      "/docs",
      "/health",
      "/users/:id",
      "/users",
    ]);
    expect(template("#open-apiary/options")!.getContents()).toBe(
      'export const base = "";\n',
    );
  });
});

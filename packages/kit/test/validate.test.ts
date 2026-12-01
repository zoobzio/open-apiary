import type { OpenApiConfig } from "../src/types";

import { join } from "node:path";
import { apiary } from "@open-apiary/schema";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { InvalidConfigError, InvalidSourceError } from "../src/error";
import { validateConfig, validateSource } from "../src/validate";
import { CONFIG, PROJECT, endpointOf, foundOf, thrown } from "./helpers";

/** A config whose `security` names a declared scheme. */
const secured = {
  source: "./src",
  security: "bearer",
  openapi: {
    components: { securitySchemes: { bearer: { type: "http" } } },
  },
};

describe("validateConfig", () => {
  it("returns the source, the directories of its layout, and the default output directory", () => {
    const expected = {
      source: join(PROJECT, "src"),
      endpoints: join(PROJECT, "src", "endpoints"),
      providers: join(PROJECT, "src", "providers"),
      contracts: join(PROJECT, "src", "contracts"),
      types: join(PROJECT, "src", "types"),
      outDir: ".dist",
      presets: [],
    };
    expect(validateConfig({ source: "./src" }, PROJECT)).toEqual(expected);
    // The source defaults to `./src`.
    expect(validateConfig({}, PROJECT)).toEqual(expected);
  });

  it("leaves out a directory of the layout that the source lacks", () => {
    expect(validateConfig({ source: "./src/endpoints" }, PROJECT)).toEqual({
      source: join(PROJECT, "src", "endpoints"),
      // The only directory of the layout there is the `users` of the
      // fixture, which is none of the four.
      outDir: ".dist",
      presets: [],
    });
  });

  it("normalizes the output directory relative to the root", () => {
    expect(validateConfig({ outDir: "./out/" }, PROJECT).outDir).toBe("out");
    expect(validateConfig({ outDir: "a/../build/api" }, PROJECT).outDir).toBe(
      join("build", "api"),
    );
  });

  it("takes presets with no source directory", () => {
    expect(
      validateConfig({ presets: ["@acme/a", "@acme/b"] }, join(PROJECT, "src")),
    ).toEqual({ outDir: ".dist", presets: ["@acme/a", "@acme/b"] });
  });

  it("rejects a project with no source directory and no preset", () => {
    const root = join(PROJECT, "src");
    for (const config of [{}, { presets: [] }]) {
      expect(
        thrown(() => validateConfig(config, root), InvalidConfigError).issues,
      ).toEqual([
        `the project has no source directory at ${join(root, "src")}, and the config lists no \`presets\``,
      ]);
    }
  });

  it("rejects presets that are not package names, and a preset listed twice", () => {
    expect(
      thrown(
        () => validateConfig({ presets: [""] }, PROJECT),
        InvalidConfigError,
      ).issues,
    ).toEqual(["`presets` must be a list of package names"]);
    expect(
      thrown(
        () => validateConfig({ presets: ["@acme/a", "@acme/a"] }, PROJECT),
        InvalidConfigError,
      ).issues,
    ).toEqual(['`presets` lists "@acme/a" twice']);
  });

  it.each(["contracts", "providers"])(
    "rejects `%s`, which the layout of the source replaced",
    (key) => {
      const error = thrown(
        () => validateConfig({ [key]: `./src/${key}.ts` } as object, PROJECT),
        InvalidConfigError,
      );
      expect(error.issues).toEqual([
        `\`${key}\` is not a member of the config: the build takes every file under \`${key}/\` of the source directory`,
      ]);
    },
  );

  it("accepts a security scheme that the components declare", () => {
    expect(() => validateConfig(secured, PROJECT)).not.toThrow();
  });

  it("rejects an empty source", () => {
    expect(() => validateConfig({ source: "" }, PROJECT)).toThrow(
      InvalidConfigError,
    );
    const error = thrown(
      () => validateConfig({ source: "" }, PROJECT),
      InvalidConfigError,
    );
    expect(error.issues).toEqual(["`source` is empty"]);
  });

  it("rejects a source that does not exist", () => {
    const error = thrown(
      () => validateConfig({ source: "./nowhere" }, PROJECT),
      InvalidConfigError,
    );
    expect(error.issues).toHaveLength(1);
    expect(error.issues[0]).toContain("`source` is not a directory");
    expect(error.issues[0]).toContain(join(PROJECT, "nowhere"));
  });

  it("rejects a source that is a file", () => {
    const error = thrown(
      () => validateConfig({ source: "./package.json" }, PROJECT),
      InvalidConfigError,
    );
    expect(error.issues).toHaveLength(1);
    expect(error.issues[0]).toContain("`source` is not a directory");
  });

  it.each(["..", "../sibling", ".", "./", "src/..", "/tmp/elsewhere"])(
    "rejects the output directory %s",
    (outDir) => {
      const error = thrown(
        () => validateConfig({ source: "./src", outDir }, PROJECT),
        InvalidConfigError,
      );
      expect(error.issues).toHaveLength(1);
      expect(error.issues[0]).toContain(
        "`outDir` must be inside the project root",
      );
    },
  );

  it("rejects a security scheme that the components do not declare", () => {
    const error = thrown(
      () =>
        validateConfig(
          {
            source: "./src",
            security: "oauth",
            openapi: { components: { securitySchemes: { bearer: {} } } },
          },
          PROJECT,
        ),
      InvalidConfigError,
    );
    expect(error.issues).toEqual([
      '`security` names "oauth", but `openapi.components.securitySchemes` does not declare it',
    ]);
  });

  it("rejects a security scheme when there are no components", () => {
    const error = thrown(
      () => validateConfig({ source: "./src", security: "bearer" }, PROJECT),
      InvalidConfigError,
    );
    expect(error.issues).toHaveLength(1);
    expect(error.issues[0]).toContain('`security` names "bearer"');
  });

  it("rejects an empty security name", () => {
    const error = thrown(
      () => validateConfig({ ...secured, security: "" }, PROJECT),
      InvalidConfigError,
    );
    expect(error.issues).toEqual([
      "`security` must be the name of a security scheme",
    ]);
  });

  it("rejects an openapi member that is not an object", () => {
    const error = thrown(
      () =>
        validateConfig(
          { source: "./src", openapi: "yes" as unknown as OpenApiConfig },
          PROJECT,
        ),
      InvalidConfigError,
    );
    expect(error.issues).toEqual(["`openapi` must be an object"]);
  });

  it("takes a list of scopes", () => {
    expect(() =>
      validateConfig({ scopes: ["users:read", "users:write"] }, PROJECT),
    ).not.toThrow();
    expect(() => validateConfig({ scopes: [] }, PROJECT)).not.toThrow();
  });

  it("rejects scopes that are not a list of names", () => {
    for (const scopes of ["users:read", ["users:read", ""], [1]]) {
      const error = thrown(
        () =>
          validateConfig({ scopes: scopes as unknown as string[] }, PROJECT),
        InvalidConfigError,
      );
      expect(error.issues).toEqual(["`scopes` must be a list of scope names"]);
    }
  });

  it("rejects a scope that the list holds twice", () => {
    const error = thrown(
      () =>
        validateConfig(
          { scopes: ["users:read", "users:write", "users:read"] },
          PROJECT,
        ),
      InvalidConfigError,
    );
    expect(error.issues).toEqual(['`scopes` lists "users:read" twice']);
  });

  it("reports every problem at once", () => {
    const error = thrown(
      () =>
        validateConfig(
          { source: "", outDir: "..", security: "bearer" },
          PROJECT,
        ),
      InvalidConfigError,
    );
    expect(error.issues).toHaveLength(3);
    expect(error.message).toContain("`source` is empty");
    expect(error.message).toContain("`outDir` must be inside");
    expect(error.message).toContain('`security` names "bearer"');
  });
});

/** The output of the endpoints under test. */
const Out = z.object({ ok: z.boolean() });

/** A complete endpoint on a route with one parameter. */
const getUser = apiary
  .GET("/users/{id}", { path: z.object({ id: z.string() }) }, Out)
  .handle(() => ({ ok: true }));

/** A complete endpoint on a route with no parameters. */
const listUsers = apiary.GET("/users", {}, Out).handle(() => ({ ok: true }));

describe("validateSource", () => {
  it("returns the endpoints with their ids, sorted by id", () => {
    const found = foundOf([
      endpointOf(listUsers, "src/list.ts"),
      endpointOf(getUser, "src/get.ts"),
      endpointOf(
        apiary.POST("/users", {}, Out).handle(() => ({ ok: true })),
        "src/create.ts",
      ),
      endpointOf(
        apiary
          .DELETE("/users/{id}", { path: z.object({ id: z.string() }) }, Out)
          .handle(() => ({ ok: true })),
        "src/remove.ts",
      ),
    ]);
    const identified = validateSource(found, CONFIG, "/project");
    expect(identified.map((endpoint) => endpoint.id)).toEqual([
      "deleteUsersById",
      "getUsers",
      "getUsersById",
      "postUsers",
    ]);
    expect(identified[1]).toEqual({ ...found.endpoints[0], id: "getUsers" });
  });

  it("honors the operation id of withSpec", () => {
    const found = foundOf([
      endpointOf(listUsers.withSpec({ operationId: "listUsers" }), "src/a.ts"),
      endpointOf(getUser, "src/b.ts"),
    ]);
    expect(validateSource(found, CONFIG, "/project").map((e) => e.id)).toEqual([
      "getUsersById",
      "listUsers",
    ]);
  });

  it("derives the id when the operation id of withSpec is empty", () => {
    const found = foundOf([
      endpointOf(listUsers.withSpec({ operationId: "" }), "src/a.ts"),
    ]);
    expect(validateSource(found, CONFIG, "/project")[0]?.id).toBe("getUsers");
  });

  it("returns an empty list for an empty scan", () => {
    expect(validateSource(foundOf(), CONFIG, "/project")).toEqual([]);
  });

  it("rejects an endpoint with no handler", () => {
    const found = foundOf([
      endpointOf(apiary.GET("/users", {}, Out), "src/list.ts"),
    ]);
    expect(() => validateSource(found, CONFIG, "/project")).toThrow(
      InvalidSourceError,
    );
    const error = thrown(
      () => validateSource(found, CONFIG, "/project"),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      "src/list.ts: the endpoint has no handler — call .handle()",
    ]);
  });

  it("rejects two endpoints on one method and route", () => {
    const found = foundOf([
      endpointOf(listUsers, "src/a.ts"),
      endpointOf(listUsers.withSpec({ operationId: "other" }), "src/b.ts"),
    ]);
    const error = thrown(
      () => validateSource(found, CONFIG, "/project"),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      "src/b.ts: GET /users is also defined in src/a.ts",
    ]);
  });

  it("allows one route under two methods", () => {
    const found = foundOf([
      endpointOf(listUsers, "src/a.ts"),
      endpointOf(
        apiary.POST("/users", {}, Out).handle(() => ({ ok: true })),
        "src/b.ts",
      ),
    ]);
    expect(() => validateSource(found, CONFIG, "/project")).not.toThrow();
  });

  it("rejects a path validator that misses a parameter", () => {
    const found = foundOf([
      endpointOf(getUser, "src/get.ts", { input: { path: z.object({}) } }),
    ]);
    const error = thrown(
      () => validateSource(found, CONFIG, "/project"),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      "src/get.ts: the route has the parameters [id] but the `path` validator has []",
    ]);
  });

  it("rejects a route with parameters and no path validator", () => {
    const found = foundOf([endpointOf(getUser, "src/get.ts", { input: {} })]);
    const error = thrown(
      () => validateSource(found, CONFIG, "/project"),
      InvalidSourceError,
    );
    expect(error.issues[0]).toContain(
      "the route has the parameters [id] but the `path` validator has []",
    );
  });

  it("rejects a path validator with an extra member", () => {
    const found = foundOf([
      endpointOf(getUser, "src/get.ts", {
        input: { path: z.object({ id: z.string(), extra: z.string() }) },
      }),
    ]);
    const error = thrown(
      () => validateSource(found, CONFIG, "/project"),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      "src/get.ts: the route has the parameters [id] but the `path` validator has [id, extra]",
    ]);
  });

  it("rejects a path validator on a route with no parameters", () => {
    const found = foundOf([
      endpointOf(listUsers, "src/list.ts", {
        input: { path: z.object({ id: z.string() }) },
      }),
    ]);
    const error = thrown(
      () => validateSource(found, CONFIG, "/project"),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      "src/list.ts: the route has the parameters [] but the `path` validator has [id]",
    ]);
  });

  it("accepts a path validator whose members are in another order", () => {
    const found = foundOf([
      endpointOf(
        apiary
          .GET(
            "/a/{x}/b/{y}",
            { path: z.object({ y: z.string(), x: z.string() }) },
            Out,
          )
          .handle(() => ({ ok: true })),
        "src/ab.ts",
      ),
    ]);
    expect(() => validateSource(found, CONFIG, "/project")).not.toThrow();
  });

  it("rejects two endpoints with one derived operation id", () => {
    const found = foundOf([
      endpointOf(listUsers, "src/a.ts"),
      endpointOf(
        apiary.GET("/users/", {}, Out).handle(() => ({ ok: true })),
        "src/b.ts",
      ),
    ]);
    const error = thrown(
      () => validateSource(found, CONFIG, "/project"),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      'src/b.ts: the operation id "getUsers" is also used by src/a.ts',
    ]);
  });

  it("rejects an operation id of withSpec that another endpoint derives", () => {
    const found = foundOf([
      endpointOf(listUsers, "src/a.ts"),
      endpointOf(getUser.withSpec({ operationId: "getUsers" }), "src/b.ts"),
    ]);
    const error = thrown(
      () => validateSource(found, CONFIG, "/project"),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      'src/b.ts: the operation id "getUsers" is also used by src/a.ts',
    ]);
  });

  it("rejects withAuth when the config sets no security scheme", () => {
    const found = foundOf([endpointOf(listUsers.withAuth(), "src/a.ts")]);
    const error = thrown(
      () => validateSource(found, CONFIG, "/project"),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      "src/a.ts: the endpoint requires a caller, but the config sets no `security` scheme",
    ]);
  });

  it("rejects scopes when the config sets no security scheme", () => {
    const found = foundOf([
      endpointOf(listUsers.withScopes("users:read"), "src/a.ts"),
    ]);
    const error = thrown(
      () => validateSource(found, CONFIG, "/project"),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      "src/a.ts: the endpoint has scopes, but the config sets no `security` scheme",
    ]);
    expect(() => validateSource(found, secured, "/project")).not.toThrow();
  });

  it("rejects a scope that the scopes of the config do not list", () => {
    const found = foundOf([
      endpointOf(listUsers.withScopes("users:read", "users:raed"), "src/a.ts"),
      endpointOf(getUser.withScopes("admin", "root"), "src/b.ts"),
    ]);
    const error = thrown(
      () =>
        validateSource(
          found,
          { ...secured, scopes: ["users:read"] },
          "/project",
        ),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      'src/a.ts: the endpoint asks for "users:raed", but the `scopes` of the config does not list it',
      'src/b.ts: the endpoint asks for "admin", "root", but the `scopes` of the config do not list them',
    ]);
  });

  it("takes any scope when the config lists none, and each one that it lists", () => {
    const found = foundOf([
      endpointOf(listUsers.withScopes("users:read"), "src/a.ts"),
      endpointOf(getUser, "src/b.ts"),
    ]);
    expect(() => validateSource(found, secured, "/project")).not.toThrow();
    expect(() =>
      validateSource(
        found,
        { ...secured, scopes: ["users:read", "users:write"] },
        "/project",
      ),
    ).not.toThrow();
  });

  it("names the preset of an endpoint whose scope the config does not list", () => {
    const found = foundOf([
      {
        ...endpointOf(listUsers.withScopes("clock:read"), "src/a.ts"),
        preset: "@acme/preset",
      },
    ]);
    const error = thrown(
      () => validateSource(found, { ...secured, scopes: [] }, "/project"),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      '@acme/preset (GET /users): the endpoint asks for "clock:read", but the `scopes` of the config does not list it',
    ]);
  });

  it("rejects two routes that differ only in the name of a parameter", () => {
    const other = apiary
      .GET("/users/{userId}", { path: z.object({ userId: z.string() }) }, Out)
      .handle(() => ({ ok: true }))
      .withSpec({ operationId: "getUserAgain" });
    const found = foundOf([
      endpointOf(getUser, "src/a.ts"),
      endpointOf(other, "src/b.ts"),
    ]);
    const error = thrown(
      () => validateSource(found, CONFIG, "/project"),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      "src/b.ts: GET /users/{userId} matches the same requests as /users/{id} in src/a.ts",
    ]);
  });

  it("accepts one route shape under two methods", () => {
    const remove = apiary
      .DELETE(
        "/users/{userId}",
        { path: z.object({ userId: z.string() }) },
        Out,
      )
      .handle(() => ({ ok: true }));
    const found = foundOf([
      endpointOf(getUser, "src/a.ts"),
      endpointOf(remove, "src/b.ts"),
    ]);
    expect(() => validateSource(found, CONFIG, "/project")).not.toThrow();
  });

  it("rejects an operation id that cannot name a file", () => {
    for (const id of ["users/list", "list users", "../up", "a.b"]) {
      const found = foundOf([
        endpointOf(listUsers.withSpec({ operationId: id }), "src/a.ts"),
      ]);
      const error = thrown(
        () => validateSource(found, CONFIG, "/project"),
        InvalidSourceError,
      );
      expect(error.issues).toEqual([
        `src/a.ts: the operation id "${id}" names the route module, so it can only have letters, digits, "_", and "-"`,
      ]);
    }
  });

  it("accepts an operation id with digits, an underscore, and a dash", () => {
    const found = foundOf([
      endpointOf(listUsers.withSpec({ operationId: "list_users-v2" }), "a.ts"),
    ]);
    expect(validateSource(found, CONFIG, "/project")[0]?.id).toBe(
      "list_users-v2",
    );
  });

  it("rejects two operation ids that differ only in case", () => {
    const found = foundOf([
      endpointOf(listUsers, "src/a.ts"),
      endpointOf(getUser.withSpec({ operationId: "GetUsers" }), "src/b.ts"),
    ]);
    const error = thrown(
      () => validateSource(found, CONFIG, "/project"),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      'src/b.ts: the operation id "GetUsers" is also used by src/a.ts',
    ]);
  });

  it("reports every issue of every endpoint at once", () => {
    const found = foundOf([
      endpointOf(apiary.GET("/users", {}, Out).withScopes("x"), "src/a.ts"),
      endpointOf(listUsers, "src/b.ts"),
    ]);
    const error = thrown(
      () => validateSource(found, CONFIG, "/project"),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      "src/a.ts: the endpoint has no handler — call .handle()",
      "src/a.ts: the endpoint has scopes, but the config sets no `security` scheme",
      "src/b.ts: GET /users is also defined in src/a.ts",
      'src/b.ts: the operation id "getUsers" is also used by src/a.ts',
    ]);
    expect(error.message).toContain("the source is invalid");
  });

  it("names files relative to the root", () => {
    const found = foundOf([
      endpointOf(apiary.GET("/users", {}, Out), "deep/nested/list.ts"),
    ]);
    const error = thrown(
      () => validateSource(found, CONFIG, "/project"),
      InvalidSourceError,
    );
    expect(error.issues[0]?.startsWith("deep/nested/list.ts: ")).toBe(true);
  });
});

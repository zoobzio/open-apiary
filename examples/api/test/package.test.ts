import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, expectTypeOf, it } from "vitest";

import { generate, manifest as manifestOf } from "@open-apiary/kit";
import { mockCaller } from "@open-apiary/testing";
import type { Context } from "open-apiary";
import type { paths } from "../.dist/openapi";
import type {
  Audit as AuditProvider,
  Clock as ClockProvider,
  Users as UsersProvider,
} from "../.dist/types.mjs";

import {
  ApiaryException,
  ForbiddenException,
  UnauthorizedException,
  UnregisteredProviderError,
  invoke as call,
  isEndpoint,
  makeApiary,
  makeContainer,
} from "open-apiary";

import config from "../apiary.config";
import {
  AuditContract as Audit,
  ClockContract as Clock,
  TrailContract as Trail,
  UsersContract as Users,
} from "../.dist/contracts.mjs";
import bundle, { endpoints } from "../.dist/index.mjs";
import manifest from "../.dist/manifest.json";
import document from "../.dist/openapi.json";
import pkg from "../package.json";

/** The directory of the example package. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The output directory of the build. */
const DIST = fileURLToPath(new URL("../.dist/", import.meta.url));

/** The operation ids of the package, in id order. */
const IDS = [
  "deleteUsersById",
  "getAudit",
  "getHealth",
  "getMe",
  "getTime",
  "getUsers",
  "getUsersById",
  "postUsers",
];

/** A user, as the directory holds it. */
type User = ReturnType<UsersProvider["create"]>;

/** The directory of the tests, in memory. */
class FakeUsers implements UsersProvider {
  private readonly users = new Map<string, User>();
  list = (): User[] => [...this.users.values()];
  find = (id: string): User | undefined => this.users.get(id);
  create = (input: { name: string; email: string }): User => {
    const user = {
      id: crypto.randomUUID(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.users.set(user.id, user);
    return user;
  };
  remove = (id: string): boolean => this.users.delete(id);
}

/** What the audit trails of the calls noted. */
const notes: string[] = [];

/** The audit trail of one call of the tests. */
class FakeAudit implements AuditProvider {
  static readonly perLifetime = true;
  constructor(private readonly ctx: Context) {}
  note(action: string): void {
    notes.push(`${String(this.ctx.caller?.subject)}: ${action}`);
  }
}

/** The clock of the tests: one fixed time. */
class FakeClock implements ClockProvider {
  now = (): Date => new Date("2020-01-01T00:00:00.000Z");
}

/**
 * The container of the tests, with a fake under each contract that a route
 * of the tests resolves. A test registers a class by hand: an API fills its
 * contracts with the classes under its `providers/`. The clock is a contract
 * of the preset.
 */
const container = makeContainer<Context>()
  .register(Users, FakeUsers)
  .register(Audit, FakeAudit)
  .register(Clock, FakeClock);

/** Calls one endpoint with the providers of the tests. */
const invoke = ((endpoint, raw, caller) =>
  call(endpoint, raw, caller, { container })) as typeof call;

/** An operation of the document, by id. */
const operation = (id: string): Record<string, unknown> => {
  for (const item of Object.values(document.paths)) {
    for (const op of Object.values(item) as Record<string, unknown>[]) {
      if (op.operationId === id) {
        return op;
      }
    }
  }
  throw new Error(`no operation ${id}`);
};

/** Loads the endpoint of a route, as a server does at the first request. */
const route = async <K extends keyof typeof endpoints>(id: K) => {
  const module = await endpoints[id].load();
  return module.default as Awaited<
    ReturnType<(typeof endpoints)[K]["load"]>
  >["default"];
};

describe("the built package", () => {
  it("exports the bundle with every endpoint by id", () => {
    expect(Object.keys(bundle.endpoints)).toEqual(IDS);
    expect(bundle.endpoints).toBe(endpoints);
  });

  it("lists the same data in the manifest and in the bundle", () => {
    expect(manifest.endpoints.map((entry) => entry.id)).toEqual(IDS);
    expect(
      Object.values(endpoints).map(({ load: _load, ...data }) => data),
    ).toEqual(manifest.endpoints);
    expect(manifest.endpoints[6]).toEqual({
      id: "getUsersById",
      method: "GET",
      route: "/users/{id}",
      status: 200,
      scopes: ["users:read"],
      tags: ["users"],
    });
  });

  it("writes one module for each route", async () => {
    const files = await readdir(`${DIST}routes`);
    expect(files.filter((file) => file.endsWith(".mjs")).sort()).toEqual(
      IDS.map((id) => `${id}.mjs`).sort(),
    );
  });

  it("loads no endpoint with the bundle: each loader imports its route module", async () => {
    const source = await readFile(`${DIST}index.mjs`, "utf8");
    // The one import of the bundle is the providers module.
    const imports = source.match(/^import .*$/gm) ?? [];
    expect(imports).toHaveLength(1);
    expect(imports[0]).toContain("providers");
    for (const id of IDS) {
      expect(source).toContain(`import("./routes/${id}.mjs")`);
    }
  });

  it("resolves a route by the name of the package", async () => {
    const module = await import("@open-apiary/example-api/routes/getHealth");
    expect(isEndpoint(module.default)).toBe(true);
    expect(module.default).toBe(await route("getHealth"));
  });

  it("writes a contract once, in a chunk that the routes and the contracts module share", async () => {
    const get = await readFile(`${DIST}routes/getUsersById.mjs`, "utf8");
    const list = await readFile(`${DIST}routes/getUsers.mjs`, "utf8");
    const contracts = await readFile(`${DIST}contracts.mjs`, "utf8");
    const chunk = /from "\.\.\/(_chunks\/users[^"]*\.mjs)"/.exec(get)?.[1];
    expect(chunk).toBeDefined();
    expect(list).toContain(`from "../${chunk}"`);
    expect(contracts).toContain(`from "./${chunk}"`);
  });

  it("exports the contracts of the providers, by their keys", () => {
    expect(pkg.exports["./contracts"].import).toBe("./.dist/contracts.mjs");
    expect(Users.key).toBe("users");
    expect(Audit.key).toBe("audit");
    expect(Trail.key).toBe("trail");
    expect(manifest.contracts).toEqual(["audit", "clock", "trail", "users"]);
    expect(bundle.contracts).toEqual(manifest.contracts);
  });

  it("exports the exception classes, by their codes", async () => {
    expect(pkg.exports["./exceptions"].import).toBe("./.dist/exceptions.mjs");
    const exceptions = await import("../.dist/exceptions.mjs");
    expect(exceptions.UserNotFound.code).toBe("user_not_found");
    expect(manifest.exceptions).toEqual(["user_not_found"]);
  });

  it("ships a class for every contract, so a server registers none", async () => {
    expect(manifest.providers).toEqual(manifest.contracts);
    const api = makeApiary(bundle);
    expect(() => api.check()).not.toThrow();
    const writer = mockCaller(["users:write"], { subject: "writer" });
    const made = await api.invoke(
      "postUsers",
      { body: { name: "Ada", email: "ada@example.com" } },
      writer,
    );
    // The audit of the call is per lifetime. It wrote its notes to the trail, a
    // singleton, when the call ended.
    const trail = await api.invoke("getAudit", {}, mockCaller(["audit:read"]));
    expect(trail.body).toEqual([`writer: created ${made.body.id}`]);
  });

  it("exports the interfaces of the contracts as types", () => {
    expectTypeOf<UsersProvider["find"]>().returns.toEqualTypeOf<
      User | undefined
    >();
    expectTypeOf<ClockProvider["now"]>().returns.toEqualTypeOf<Date>();
  });
});

describe("the preset", () => {
  it("adds its endpoint as a route module that exports the one of its package", async () => {
    const source = await readFile(`${DIST}routes/getTime.mjs`, "utf8");
    expect(source.trim()).toBe(
      'export { default } from "@open-apiary/example-preset/routes/getTime";',
    );
    const own = await import("@open-apiary/example-preset/routes/getTime");
    expect(await route("getTime")).toBe(own.default);
  });

  it("adds its contract to the contracts of the package", async () => {
    const own = await import("@open-apiary/example-preset/contracts");
    expect(Clock).toBe(own.ClockContract);
    expect(manifest.contracts).toContain("clock");
  });

  it("ships its provider in the bundle, before those of the package", () => {
    expect(
      bundle.providers.map((provider) => [
        provider.contract.key,
        provider.name,
      ]),
    ).toEqual([
      ["clock", "SystemClock"],
      ["audit", "RequestAudit"],
      ["trail", "MemoryTrail"],
      ["users", "MemoryUsers"],
    ]);
  });

  it("fills its contract for its own endpoint and for one of the package", async () => {
    // No class of this package fills the clock. The bundle holds the one of the preset.
    const api = makeApiary(bundle);
    const time = await api.invoke("getTime", {}, mockCaller());
    expect(Number.isNaN(Date.parse(time.body.time))).toBe(false);
    const health = await api.invoke("getHealth", {}, mockCaller());
    expect(health.body.ok).toBe(true);
    expect(Number.isNaN(Date.parse(health.body.time))).toBe(false);
  });

  it("gives way to a class that a test registers", async () => {
    const api = makeApiary(bundle).register(Clock, FakeClock);
    const time = await api.invoke("getTime", {}, mockCaller());
    const health = await api.invoke("getHealth", {}, mockCaller());
    expect(time.body.time).toBe("2020-01-01T00:00:00.000Z");
    expect(health.body.time).toBe("2020-01-01T00:00:00.000Z");
  });
});

describe("the OpenAPI document", () => {
  it("ships its types beside it", () => {
    type Get = paths["/users/{id}"]["get"];
    expectTypeOf<Get["parameters"]["path"]>().toEqualTypeOf<{ id: string }>();
    expectTypeOf<
      Get["responses"][200]["content"]["application/json"]
    >().toHaveProperty("id");
    expectTypeOf<paths["/health"]["post"]>().toEqualTypeOf<undefined>();
  });

  it("names the API and takes the version of the package", () => {
    expect(document.openapi).toBe("3.1.0");
    expect(document.info.title).toBe("Example API");
    expect(document.info.version).toBe(pkg.version);
    expect(document.servers).toEqual([{ url: "/api" }]);
  });

  it("declares the bearer scheme and binds the scopes to it", () => {
    expect(document.components.securitySchemes.bearer).toEqual({
      type: "http",
      scheme: "bearer",
    });
    const scoped: Record<string, string[]> = {
      deleteUsersById: ["users:write"],
      getAudit: ["audit:read"],
      getUsers: ["users:read"],
      getUsersById: ["users:read"],
      postUsers: ["users:write"],
    };
    for (const [id, scopes] of Object.entries(scoped)) {
      expect(operation(id).security).toEqual([{ bearer: scopes }]);
    }
    expect(operation("getHealth")).not.toHaveProperty("security");
    expect(operation("getTime")).not.toHaveProperty("security");
  });

  it("lists every operation once under its path", () => {
    expect(Object.keys(document.paths).sort()).toEqual([
      "/audit",
      "/health",
      "/me",
      "/time",
      "/users",
      "/users/{id}",
    ]);
    const ids = Object.values(document.paths).flatMap((item) =>
      Object.values(item).map((op) => op.operationId),
    );
    expect(ids.sort()).toEqual(IDS);
  });

  it("describes the delete as 204 with no content and 404 with a problem", () => {
    const responses = operation("deleteUsersById").responses as Record<
      string,
      Record<string, unknown>
    >;
    expect(Object.keys(responses).sort()).toEqual([
      "204",
      "400",
      "401",
      "403",
      "404",
      "500",
    ]);
    expect(responses["204"]).toEqual({ description: "No Content" });
    expect(responses["404"]).toEqual({
      description: "Not Found",
      content: {
        "application/problem+json": {
          schema: { $ref: "#/components/schemas/UserNotFoundProblem" },
        },
      },
    });
    expect(document.components.schemas.UserNotFoundProblem).toMatchObject({
      type: "object",
      properties: {
        status: { const: 404 },
        code: { const: "user_not_found" },
        id: { type: "string", format: "uuid" },
      },
      required: ["type", "title", "status", "code", "id"],
    });
  });

  it("lists the scheme with no scope for the endpoint that only requires a caller", () => {
    expect(operation("getMe").security).toEqual([{ bearer: [] }]);
    expect(Object.keys(operation("getMe").responses as object)).toEqual([
      "200",
      "401",
      "500",
    ]);
    expect(operation("getHealth")).not.toHaveProperty("security");
  });

  it("requires the body of the create", () => {
    expect(operation("postUsers").requestBody).toMatchObject({
      required: true,
      content: {
        "application/json": {
          schema: { $ref: "#/components/schemas/NewUser" },
        },
      },
    });
    expect(document.components.schemas.NewUser).toMatchObject({
      type: "object",
      required: ["name", "email"],
    });
    expect(operation("postUsers").responses).toHaveProperty("201");
  });

  it("has the user once, as a model that each endpoint refers to", () => {
    const user = { $ref: "#/components/schemas/User" };
    const bodyOf = (id: string, status: string): unknown =>
      (
        operation(id).responses as Record<
          string,
          { content: Record<string, { schema: unknown }> }
        >
      )[status]?.content["application/json"]?.schema;
    expect(bodyOf("getUsersById", "200")).toEqual(user);
    expect(bodyOf("postUsers", "201")).toEqual(user);
    expect(bodyOf("getUsers", "200")).toEqual({ type: "array", items: user });
    expect(document.components.schemas.User).toMatchObject({
      type: "object",
      required: ["id", "name", "email", "createdAt"],
    });
  });

  it("coerces the limit of the list in the document", () => {
    expect(operation("getUsers").parameters).toEqual([
      {
        name: "limit",
        in: "query",
        required: false,
        schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      },
    ]);
  });
});

describe("the routes", () => {
  const reader = mockCaller(["users:read"], { subject: "reader" });
  const writer = mockCaller(["users:write"], { subject: "writer" });
  let userId: string;

  it("reports health with the time of the clock", async () => {
    const { status, body } = await invoke(
      await route("getHealth"),
      {},
      mockCaller(),
    );
    expect(status).toBe(200);
    expect(body.ok).toBe(true);
    expect(Number.isNaN(Date.parse(body.time))).toBe(false);
  });

  it("makes a user with a uuid id", async () => {
    const { status, body } = await invoke(
      await route("postUsers"),
      { body: { name: "Ada", email: "ada@example.com" } },
      writer,
    );
    expect(status).toBe(201);
    expect(body).toMatchObject({ name: "Ada", email: "ada@example.com" });
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Number.isNaN(Date.parse(body.createdAt))).toBe(false);
    userId = body.id;
    expect(notes).toEqual([`writer: created ${userId}`]);
  });

  it("fails a call of a route alone, with no container of providers", async () => {
    await expect(call(await route("getUsers"), {}, reader)).rejects.toThrow(
      UnregisteredProviderError,
    );
  });

  it("finds in one route the user that another route made", async () => {
    // The directory is a singleton of the container, so the two routes
    // resolve one instance of it.
    const { status, body } = await invoke(
      await route("getUsersById"),
      { path: { id: userId } },
      reader,
    );
    expect(status).toBe(200);
    expect(body.id).toBe(userId);
    expect(body.name).toBe("Ada");
  });

  it("types the body of a user", async () => {
    const result = await invoke(
      await route("getUsersById"),
      { path: { id: userId } },
      reader,
    );
    expectTypeOf(result.body).toEqualTypeOf<{
      id: string;
      name: string;
      email: string;
      createdAt: string;
    }>();
  });

  it("coerces the limit of the list from the query string", async () => {
    const list = await route("getUsers");
    await invoke(
      await route("postUsers"),
      { body: { name: "Grace", email: "grace@example.com" } },
      writer,
    );
    const all = await invoke(list, {}, reader);
    expect(all.body.map((user) => user.name)).toEqual(["Ada", "Grace"]);
    const one = await invoke(list, { query: { limit: "1" } }, reader);
    expect(one.body).toHaveLength(1);
    expect(one.body[0]?.id).toBe(userId);
  });

  it("rejects a limit outside the range", async () => {
    await expect(
      invoke(await route("getUsers"), { query: { limit: "0" } }, reader),
    ).rejects.toMatchObject({
      status: 400,
      code: "invalid_input",
    });
  });

  it("removes a user with no body", async () => {
    const result = await invoke(
      await route("deleteUsersById"),
      { path: { id: userId } },
      writer,
    );
    expect(result).toEqual({ status: 204, body: undefined });
  });

  it("answers 404 for the removed user", async () => {
    const call = invoke(
      await route("getUsersById"),
      { path: { id: userId } },
      reader,
    );
    await expect(call).rejects.toThrow(ApiaryException);
    await expect(call).rejects.toMatchObject({
      status: 404,
      code: "user_not_found",
      detail: `no user with id ${userId}`,
      extensions: { id: userId },
    });
    await expect(
      invoke(await route("deleteUsersById"), { path: { id: userId } }, writer),
    ).rejects.toMatchObject({ status: 404, code: "user_not_found" });
  });

  it("says who calls, and refuses a request with no caller", async () => {
    const me = await route("getMe");
    await expect(invoke(me, {}, reader)).resolves.toEqual({
      status: 200,
      body: { subject: "reader", scopes: ["users:read"] },
    });
    await expect(invoke(me, {}, undefined)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it("refuses a caller without the scope", async () => {
    await expect(
      invoke(await route("getUsers"), {}, mockCaller(["users:write"])),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      invoke(
        await route("postUsers"),
        { body: { name: "Eve", email: "eve@example.com" } },
        reader,
      ),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      invoke(
        await route("getUsersById"),
        { path: { id: userId } },
        mockCaller(),
      ),
    ).rejects.toMatchObject({
      status: 403,
      code: "forbidden",
      extensions: { scopes: ["users:read"] },
    });
  });
});

describe("a build from the source", () => {
  it("finds the same endpoints, manifest, and document", async () => {
    const kit = await generate(config, { cwd: ROOT, version: pkg.version });
    expect(kit.endpoints.map((endpoint) => endpoint.id)).toEqual(IDS);
    expect(manifestOf(kit)).toEqual(manifest);
    expect(kit.openapi).toEqual(document);
    expect(kit.outDir).toBe(".dist");
  });
});

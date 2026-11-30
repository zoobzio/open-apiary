import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, expectTypeOf, it } from "vitest";

import { generate, manifest as manifestOf } from "@open-apiary/kit";
import { mockCaller } from "@open-apiary/testing";
import type { Context } from "open-apiary";
import type {
  Audit as AuditService,
  Users as UsersService,
} from "../.dist/contracts.mjs";

import {
  ApiaryError,
  ForbiddenError,
  UnregisteredServiceError,
  invoke as call,
  isEndpoint,
  makeContainer,
} from "open-apiary";

import config from "../apiary.config";
import { Audit, Users } from "../.dist/contracts.mjs";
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
  "getHealth",
  "getUsers",
  "getUsersById",
  "postUsers",
];

/** A user, as the directory holds it. */
type User = ReturnType<UsersService["create"]>;

/** The directory of the tests, in memory. */
class FakeUsers implements UsersService {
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
class FakeAudit implements AuditService {
  static readonly scoped = true;
  constructor(private readonly ctx: Context) {}
  note(action: string): void {
    notes.push(`${String(this.ctx.caller.subject)}: ${action}`);
  }
}

/** The container of the tests, with a class for each contract of the package. */
const container = makeContainer<Context>()
  .register(Users, FakeUsers)
  .register(Audit, FakeAudit);

/** Calls one endpoint with the services of the tests. */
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
    expect(manifest.endpoints[3]).toEqual({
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
    expect(source).not.toMatch(/^import /m);
    for (const id of IDS) {
      expect(source).toContain(`import("./routes/${id}.mjs")`);
    }
  });

  it("resolves a route by the name of the package", async () => {
    const module = await import("@open-apiary/example-api/routes/getHealth");
    expect(isEndpoint(module.default)).toBe(true);
    expect(module.default).toBe(await route("getHealth"));
  });

  it("keeps a route that needs no shared code free of it", async () => {
    const health = await readFile(`${DIST}routes/getHealth.mjs`, "utf8");
    expect(health).not.toContain("users");
    const get = await readFile(`${DIST}routes/getUsersById.mjs`, "utf8");
    const list = await readFile(`${DIST}routes/getUsers.mjs`, "utf8");
    expect(health).not.toContain("contracts");
    // The user routes and the server import one contracts module.
    expect(get).toContain('from "../contracts.mjs"');
    expect(list).toContain('from "../contracts.mjs"');
  });

  it("exports the contracts of the services, by their keys", () => {
    expect(pkg.exports["./contracts"].import).toBe("./.dist/contracts.mjs");
    expect(Users.key).toBe("users");
    expect(Audit.key).toBe("audit");
  });
});

describe("the OpenAPI document", () => {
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
      getUsers: ["users:read"],
      getUsersById: ["users:read"],
      postUsers: ["users:write"],
    };
    for (const [id, scopes] of Object.entries(scoped)) {
      expect(operation(id).security).toEqual([{ bearer: scopes }]);
    }
    expect(operation("getHealth")).not.toHaveProperty("security");
  });

  it("lists every operation once under its path", () => {
    expect(Object.keys(document.paths).sort()).toEqual([
      "/health",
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
    expect(Object.keys(responses).sort()).toEqual(["204", "404"]);
    expect(responses["204"]).toEqual({ description: "No Content" });
    expect(responses["404"]).toMatchObject({
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["error", "message"],
          },
        },
      },
    });
  });

  it("requires the body of the create", () => {
    expect(operation("postUsers").requestBody).toMatchObject({
      required: true,
      content: {
        "application/json": {
          schema: { type: "object", required: ["name", "email"] },
        },
      },
    });
    expect(operation("postUsers").responses).toHaveProperty("201");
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

  it("fails a call on a server that registered no class", async () => {
    await expect(call(await route("getUsers"), {}, reader)).rejects.toThrow(
      UnregisteredServiceError,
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
      body: { error: "invalid_input" },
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
    await expect(call).rejects.toThrow(ApiaryError);
    await expect(call).rejects.toMatchObject({
      status: 404,
      body: { error: "not_found", message: `no user with id ${userId}` },
    });
    await expect(
      invoke(await route("deleteUsersById"), { path: { id: userId } }, writer),
    ).rejects.toMatchObject({ status: 404, body: { error: "not_found" } });
  });

  it("refuses a caller without the scope", async () => {
    await expect(
      invoke(await route("getUsers"), {}, mockCaller(["users:write"])),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      invoke(
        await route("postUsers"),
        { body: { name: "Eve", email: "eve@example.com" } },
        reader,
      ),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      invoke(
        await route("getUsersById"),
        { path: { id: userId } },
        mockCaller(),
      ),
    ).rejects.toMatchObject({
      status: 403,
      body: { error: "forbidden", scopes: ["users:read"] },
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

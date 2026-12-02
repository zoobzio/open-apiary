import type { Identified, KitConfig } from "../src/types";

import {
  apiary,
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  TooManyRequestsException,
} from "@open-apiary/schema";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { InvalidSourceError } from "../src/error";
import { componentOf, derive } from "../src/openapi";
import { CONFIG, ROOT, endpointOf, identifiedOf, thrown } from "./helpers";

/** The identity of the project under test. */
const identity = { name: "fixture", version: "1.2.3" };

/** A config whose `security` names a declared scheme. */
const secured: KitConfig = {
  source: "./src",
  security: "bearer",
  openapi: {
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
    },
  },
};

/** The output of most endpoints under test. */
const User = z.object({ id: z.string(), name: z.string() });

/** An exception with an extension. */
class UserNotFound extends apiary.exception("user_not_found", 404, {
  extensions: z.object({ id: z.string(), hint: z.string().optional() }),
}) {}

/** The response of a problem under one component. */
const problem = (description: string, component: string) => ({
  description,
  content: {
    "application/problem+json": {
      schema: { $ref: `#/components/schemas/${component}` },
    },
  },
});

/** The 500 of every operation. */
const INTERNAL = problem("Internal Server Error", "InternalErrorProblem");

/** Reads the schemas of the components out of a document. */
const schemasOf = (
  doc: Record<string, unknown>,
): Record<string, Record<string, unknown>> =>
  (doc.components as { schemas: Record<string, Record<string, unknown>> })
    .schemas;

/** A complete endpoint with nothing but a route and an output. */
const listUsers = apiary.GET("/users", {}, z.array(User)).handle(() => []);

/** Derives the document of one or more endpoints under the default config. */
const document = (
  endpoints: Identified[],
  config: KitConfig = CONFIG,
): Record<string, unknown> => derive(endpoints, config, identity, ROOT);

/** Reads the operation of a method and route out of a document. */
const operationOf = (
  doc: Record<string, unknown>,
  route: string,
  method: string,
): Record<string, unknown> => {
  const paths = doc.paths as Record<string, Record<string, unknown>>;
  return paths[route]![method] as Record<string, unknown>;
};

describe("derive", () => {
  it("writes the OpenAPI version and the identity of the project", () => {
    const doc = document([]);
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.info).toEqual({ title: "fixture", version: "1.2.3" });
    expect(doc.paths).toEqual({});
  });

  it("falls back to API and 0.0.0 when the identity is empty", () => {
    expect(derive([], CONFIG, {}, ROOT).info).toEqual({
      title: "API",
      version: "0.0.0",
    });
    expect(derive([], CONFIG, { name: "only" }, ROOT).info).toEqual({
      title: "only",
      version: "0.0.0",
    });
  });

  it("makes one path item per route with lower-case method keys", () => {
    const doc = document([
      identifiedOf(listUsers, "src/list.ts"),
      identifiedOf(
        apiary
          .POST("/users", { body: User }, User)
          .handle(() => ({ id: "", name: "" })),
        "src/create.ts",
      ),
      identifiedOf(
        apiary
          .GET("/users/{id}", { path: z.object({ id: z.string() }) }, User)
          .handle(() => ({ id: "", name: "" })),
        "src/get.ts",
      ),
    ]);
    expect(Object.keys(doc.paths as object)).toEqual(["/users", "/users/{id}"]);
    const users = (doc.paths as Record<string, object>)["/users"];
    expect(Object.keys(users!)).toEqual(["get", "post"]);
    expect(operationOf(doc, "/users", "get").operationId).toBe("getUsers");
    expect(operationOf(doc, "/users", "post").operationId).toBe("postUsers");
    expect(operationOf(doc, "/users/{id}", "get").operationId).toBe(
      "getUsersById",
    );
  });

  it("writes the operation id the validation assigned", () => {
    const doc = document([identifiedOf(listUsers, "src/list.ts", "listUsers")]);
    expect(operationOf(doc, "/users", "get").operationId).toBe("listUsers");
  });

  it("omits parameters, tags, and security on a bare endpoint", () => {
    const op = operationOf(
      document([identifiedOf(listUsers, "src/a.ts")]),
      "/users",
      "get",
    );
    expect(op).not.toHaveProperty("parameters");
    expect(op).not.toHaveProperty("tags");
    expect(op).not.toHaveProperty("security");
    expect(op).not.toHaveProperty("requestBody");
  });

  it("makes a required parameter for each path member", () => {
    const doc = document([
      identifiedOf(
        apiary
          .GET(
            "/teams/{team}/users/{id}",
            { path: z.object({ team: z.string(), id: z.uuid() }) },
            User,
          )
          .handle(() => ({ id: "", name: "" })),
        "src/get.ts",
      ),
    ]);
    const op = operationOf(doc, "/teams/{team}/users/{id}", "get");
    expect(op.parameters).toEqual([
      { name: "team", in: "path", required: true, schema: { type: "string" } },
      {
        name: "id",
        in: "path",
        required: true,
        schema: expect.objectContaining({ type: "string", format: "uuid" }),
      },
    ]);
  });

  it("requires a path parameter even when its validator is optional", () => {
    const getUser = apiary
      .GET("/users/{id}", { path: z.object({ id: z.string() }) }, User)
      .handle(() => ({ id: "", name: "" }));
    const doc = document([
      {
        ...endpointOf(getUser, "src/get.ts", {
          input: { path: z.object({ id: z.string().optional() }) },
        }),
        id: "getUsersById",
      },
    ]);
    expect(operationOf(doc, "/users/{id}", "get").parameters).toEqual([
      { name: "id", in: "path", required: true, schema: { type: "string" } },
    ]);
  });

  it("makes query parameters whose required flag follows the validator", () => {
    const doc = document([
      identifiedOf(
        apiary
          .GET(
            "/users",
            {
              query: z.object({
                limit: z.coerce.number().default(20),
                q: z.string().optional(),
                sort: z.enum(["asc", "desc"]),
              }),
            },
            z.array(User),
          )
          .handle(() => []),
        "src/list.ts",
      ),
    ]);
    const op = operationOf(doc, "/users", "get");
    expect(op.parameters).toEqual([
      {
        name: "limit",
        in: "query",
        required: false,
        schema: { type: "number", default: 20 },
      },
      { name: "q", in: "query", required: false, schema: { type: "string" } },
      {
        name: "sort",
        in: "query",
        required: true,
        schema: { type: "string", enum: ["asc", "desc"] },
      },
    ]);
  });

  it("makes header parameters and lists path, query, then headers", () => {
    const doc = document([
      identifiedOf(
        apiary
          .GET(
            "/users/{id}",
            {
              path: z.object({ id: z.string() }),
              query: z.object({ expand: z.string().optional() }),
              headers: z.object({ "x-request-id": z.string() }),
            },
            User,
          )
          .handle(() => ({ id: "", name: "" })),
        "src/get.ts",
      ),
    ]);
    const op = operationOf(doc, "/users/{id}", "get");
    expect(
      (op.parameters as { name: string; in: string; required: boolean }[]).map(
        ({ name, in: location, required }) => [name, location, required],
      ),
    ).toEqual([
      ["id", "path", true],
      ["expand", "query", false],
      ["x-request-id", "header", true],
    ]);
  });

  it("makes a required JSON request body from a plain object validator", () => {
    const doc = document([
      identifiedOf(
        apiary
          .POST("/users", { body: User }, User)
          .handle(() => ({ id: "", name: "" })),
        "src/create.ts",
      ),
    ]);
    expect(operationOf(doc, "/users", "post").requestBody).toEqual({
      required: true,
      content: {
        "application/json": {
          schema: {
            type: "object",
            properties: { id: { type: "string" }, name: { type: "string" } },
            required: ["id", "name"],
          },
        },
      },
    });
  });

  it("makes a multipart and a urlencoded request body from a form of text", () => {
    const doc = document([
      identifiedOf(
        apiary
          .POST("/users", { form: User }, User)
          .handle(() => ({ id: "", name: "" })),
        "src/create.ts",
      ),
    ]);
    const schema = {
      type: "object",
      properties: { id: { type: "string" }, name: { type: "string" } },
      required: ["id", "name"],
    };
    const op = operationOf(doc, "/users", "post");
    expect(op.requestBody).toEqual({
      required: true,
      content: {
        "multipart/form-data": { schema },
        "application/x-www-form-urlencoded": { schema },
      },
    });
    expect(Object.keys(op.responses as object)).toEqual([
      "201",
      "400",
      "415",
      "500",
    ]);
  });

  it("makes a multipart request body alone from a form with a file", () => {
    const Image = z.file().meta({ id: "Image" });
    const forms = {
      plain: z.object({ image: z.file() }),
      listed: z.object({ images: z.array(z.file()).optional() }),
      model: z.object({ image: Image }),
    };
    for (const [name, form] of Object.entries(forms)) {
      const doc = document([
        identifiedOf(
          apiary
            .POST("/avatars", { form }, User)
            .handle(() => ({ id: "", name: "" })),
          "src/avatar.ts",
        ),
      ]);
      const body = operationOf(doc, "/avatars", "post").requestBody as {
        content: Record<string, unknown>;
      };
      expect(Object.keys(body.content), name).toEqual(["multipart/form-data"]);
    }
  });

  it("rejects an endpoint with a body and a form", () => {
    const found = endpointOf(
      apiary
        .POST("/users", { body: User }, User)
        .handle(() => ({ id: "", name: "" })),
      "src/create.ts",
      { input: { body: User, form: User } },
    );
    const error = thrown(
      () => document([{ ...found, id: "postUsers" }]),
      InvalidSourceError,
    );
    expect(error.issues[0]).toContain("a `body` and a `form`");
  });

  it("makes an optional request body from an optional validator", () => {
    const doc = document([
      identifiedOf(
        apiary
          .PATCH(
            "/users/{id}",
            {
              path: z.object({ id: z.string() }),
              body: User.partial().optional(),
            },
            User,
          )
          .handle(() => ({ id: "", name: "" })),
        "src/patch.ts",
      ),
    ]);
    const body = operationOf(doc, "/users/{id}", "patch").requestBody as {
      required: boolean;
    };
    expect(body.required).toBe(false);
  });

  it("writes the success response under the status with a JSON schema", () => {
    const doc = document([
      identifiedOf(listUsers, "src/list.ts"),
      identifiedOf(
        apiary
          .POST("/users", { body: User }, User)
          .handle(() => ({ id: "", name: "" })),
        "src/create.ts",
      ),
      identifiedOf(
        apiary
          .PUT("/users", {}, User)
          .withStatus(202)
          .handle(() => ({ id: "", name: "" })),
        "src/put.ts",
      ),
    ]);
    expect(operationOf(doc, "/users", "get").responses).toEqual({
      200: {
        description: "OK",
        content: {
          "application/json": {
            schema: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  name: { type: "string" },
                },
                required: ["id", "name"],
                additionalProperties: false,
              },
            },
          },
        },
      },
      500: INTERNAL,
    });
    expect(
      Object.keys(operationOf(doc, "/users", "post").responses as object),
    ).toEqual(["201", "400", "500"]);
    expect(
      (
        operationOf(doc, "/users", "post").responses as Record<
          string,
          { description: string }
        >
      )[201]?.description,
    ).toBe("Created");
    expect(
      Object.keys(operationOf(doc, "/users", "put").responses as object),
    ).toEqual(["202", "500"]);
  });

  it("writes a 204 response with no content", () => {
    const doc = document([
      identifiedOf(
        apiary
          .DELETE(
            "/users/{id}",
            { path: z.object({ id: z.string() }) },
            z.void(),
          )
          .withStatus(204)
          .handle(() => undefined),
        "src/remove.ts",
      ),
    ]);
    expect(operationOf(doc, "/users/{id}", "delete").responses).toEqual({
      204: { description: "No Content" },
      400: problem("Bad Request", "InvalidInputProblem"),
      500: INTERNAL,
    });
  });

  it("describes an unlisted status by its number", () => {
    const doc = document([
      identifiedOf(listUsers.withStatus(299), "src/list.ts"),
    ]);
    const responses = operationOf(doc, "/users", "get").responses as Record<
      string,
      { description: string }
    >;
    expect(responses[299]?.description).toBe("Response 299");
  });

  it("adds a response for each exception of withExceptions, and the 500", () => {
    const doc = document([
      identifiedOf(
        listUsers
          .withExceptions(UserNotFound)
          .withExceptions(BadGatewayException),
        "src/list.ts",
      ),
    ]);
    expect(operationOf(doc, "/users", "get").responses).toMatchObject({
      404: problem("Not Found", "UserNotFoundProblem"),
      500: INTERNAL,
      502: problem("Bad Gateway", "BadGatewayProblem"),
    });
    expect(
      Object.keys(operationOf(doc, "/users", "get").responses as object),
    ).toEqual(["200", "404", "500", "502"]);
  });

  it("writes the schema of each problem under the components, in name order", () => {
    const doc = document([
      identifiedOf(listUsers.withExceptions(UserNotFound), "src/list.ts"),
    ]);
    expect(schemasOf(doc)).toEqual({
      InternalErrorProblem: {
        type: "object",
        properties: {
          type: {
            type: "string",
            format: "uri-reference",
            const: "about:blank",
          },
          title: { type: "string" },
          status: { type: "integer", const: 500 },
          detail: { type: "string" },
          instance: { type: "string", format: "uri-reference" },
          code: { type: "string", const: "internal_error" },
        },
        required: ["type", "title", "status", "code"],
      },
      UserNotFoundProblem: {
        type: "object",
        properties: {
          type: {
            type: "string",
            format: "uri-reference",
            const: "about:blank",
          },
          title: { type: "string" },
          status: { type: "integer", const: 404 },
          detail: { type: "string" },
          instance: { type: "string", format: "uri-reference" },
          code: { type: "string", const: "user_not_found" },
          id: { type: "string" },
          hint: { type: "string" },
        },
        required: ["type", "title", "status", "code", "id"],
      },
    });
    expect(Object.keys(schemasOf(doc))).toEqual([
      "InternalErrorProblem",
      "UserNotFoundProblem",
    ]);
  });

  it("writes the type of an exception that names one", () => {
    class Quota extends apiary.exception("quota_exceeded", 429, {
      title: "Quota Exceeded",
      type: "https://example.com/problems/quota",
    }) {}
    const doc = document([
      identifiedOf(listUsers.withExceptions(Quota), "src/list.ts"),
    ]);
    expect(
      (
        operationOf(doc, "/users", "get").responses as Record<string, unknown>
      )[429],
    ).toEqual(problem("Quota Exceeded", "QuotaExceededProblem"));
    expect(schemasOf(doc).QuotaExceededProblem?.properties).toMatchObject({
      type: { const: "https://example.com/problems/quota" },
    });
  });

  it("lists the exceptions of one status under oneOf", () => {
    class OrgNotFound extends apiary.exception("org_not_found", 404) {}
    const doc = document([
      identifiedOf(
        listUsers.withExceptions(UserNotFound, OrgNotFound),
        "src/list.ts",
      ),
    ]);
    expect(
      (
        operationOf(doc, "/users", "get").responses as Record<string, unknown>
      )[404],
    ).toEqual({
      description: "Not Found",
      content: {
        "application/problem+json": {
          schema: {
            oneOf: [
              { $ref: "#/components/schemas/UserNotFoundProblem" },
              { $ref: "#/components/schemas/OrgNotFoundProblem" },
            ],
          },
        },
      },
    });
  });

  it("lists the headers that the class of an exception declares", () => {
    const responses = operationOf(
      document([
        identifiedOf(
          listUsers.withExceptions(
            TooManyRequestsException,
            ServiceUnavailableException,
          ),
          "src/list.ts",
        ),
      ]),
      "/users",
      "get",
    ).responses as Record<string, { headers?: unknown }>;
    expect(responses[429]?.headers).toEqual({
      "retry-after": { required: true, schema: { type: "string" } },
    });
    expect(responses[503]?.headers).toEqual({
      "retry-after": { required: false, schema: { type: "string" } },
    });
    expect(responses[500]).not.toHaveProperty("headers");
  });

  it("requires a header of a status only when each of its exceptions does", () => {
    class Throttled extends apiary.exception("throttled", 429) {}
    const responses = operationOf(
      document([
        identifiedOf(
          listUsers.withExceptions(TooManyRequestsException, Throttled),
          "src/list.ts",
        ),
      ]),
      "/users",
      "get",
    ).responses as Record<string, { headers?: unknown }>;
    expect(responses[429]?.headers).toEqual({
      "retry-after": { required: false, schema: { type: "string" } },
    });
  });

  it("rejects a header that is not in lower case, or that the problem sets", () => {
    for (const name of ["Retry-After", "content-type"]) {
      class Odd extends apiary.exception("odd", 429, {
        headers: z.object({ [name]: z.string() }),
      }) {}
      expect(() =>
        document([identifiedOf(listUsers.withExceptions(Odd), "src/list.ts")]),
      ).toThrow(`cannot have the header \`${name}\``);
    }
  });

  it("adds the 400 of an endpoint with a validator and the 403 of one with scopes", () => {
    const doc = document(
      [
        identifiedOf(
          apiary
            .GET("/users/{id}", { path: z.object({ id: z.string() }) }, User)
            .handle(() => ({ id: "", name: "" }))
            .withScopes("users:read"),
          "src/get.ts",
        ),
      ],
      secured,
    );
    expect(operationOf(doc, "/users/{id}", "get").responses).toMatchObject({
      400: problem("Bad Request", "InvalidInputProblem"),
      403: problem("Forbidden", "ForbiddenProblem"),
      500: INTERNAL,
    });
    expect(schemasOf(doc).InvalidInputProblem?.properties).toMatchObject({
      errors: {
        type: "array",
        items: {
          type: "object",
          properties: {
            in: {
              type: "string",
              enum: ["path", "query", "header", "body", "form"],
            },
            pointer: { type: "string" },
            detail: { type: "string" },
          },
        },
      },
    });
    expect(schemasOf(doc).InvalidInputProblem?.required).toContain("errors");
    expect(schemasOf(doc).ForbiddenProblem?.required).not.toContain("scopes");
  });

  it("shares one component between the endpoints that declare an exception", () => {
    const doc = document([
      identifiedOf(listUsers.withExceptions(NotFoundException), "src/a.ts"),
      identifiedOf(
        apiary
          .GET("/orgs", {}, z.array(User))
          .handle(() => [])
          .withExceptions(NotFoundException, ConflictException),
        "src/b.ts",
      ),
    ]);
    expect(Object.keys(schemasOf(doc))).toEqual([
      "ConflictProblem",
      "InternalErrorProblem",
      "NotFoundProblem",
    ]);
  });

  it("rejects two exceptions of the build that share a code and differ", () => {
    class Other extends apiary.exception("not_found", 404, {
      title: "Nothing",
    }) {}
    const error = thrown(
      () =>
        document([
          identifiedOf(listUsers.withExceptions(NotFoundException), "src/a.ts"),
          identifiedOf(
            apiary
              .GET("/orgs", {}, z.array(User))
              .handle(() => [])
              .withExceptions(Other),
            "src/b.ts",
          ),
        ]),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      'src/b.ts: the exception "not_found" differs from another exception of the API that becomes the component `NotFoundProblem` — an exception has one definition',
    ]);
  });

  it("rejects an exception whose status is not from 400 to 599", () => {
    class Fine extends apiary.exception("fine", 200) {}
    const error = thrown(
      () =>
        document([identifiedOf(listUsers.withExceptions(Fine), "src/a.ts")]),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      'src/a.ts: the exception "fine" has the status 200, which is the success status of the endpoint',
    ]);
    class Odd extends apiary.exception("odd", 302) {}
    expect(
      thrown(
        () =>
          document([identifiedOf(listUsers.withExceptions(Odd), "src/a.ts")]),
        InvalidSourceError,
      ).issues,
    ).toEqual([
      'src/a.ts: the exception "odd" has the status 302, which is not from 400 to 599',
    ]);
  });

  it("rejects an extension with the name of a member of the problem", () => {
    class Sly extends apiary.exception("sly", 409, {
      extensions: z.object({ status: z.number(), detail: z.string() }),
    }) {}
    expect(
      thrown(
        () =>
          document([identifiedOf(listUsers.withExceptions(Sly), "src/a.ts")]),
        InvalidSourceError,
      ).issues,
    ).toEqual([
      'src/a.ts: the extensions of the exception "sly" cannot have the members `status`, `detail`',
    ]);
  });

  it("rejects a member of withExceptions that is no class of an exception", () => {
    const old = { 404: z.object({ message: z.string() }) };
    expect(
      thrown(
        () =>
          document([
            identifiedOf(listUsers.withExceptions(old as never), "src/a.ts"),
          ]),
        InvalidSourceError,
      ).issues,
    ).toEqual([
      "src/a.ts: `withExceptions` takes the classes that `apiary.exception` makes, such as `withExceptions(NotFoundException)`",
    ]);
  });

  it("lists the scheme with no scope, and the 401, for an endpoint with withAuth", () => {
    const doc = document(
      [identifiedOf(listUsers.withAuth(), "src/a.ts")],
      secured,
    );
    const op = operationOf(doc, "/users", "get");
    expect(op.security).toEqual([{ bearer: [] }]);
    expect(op.responses).toMatchObject({
      401: problem("Unauthorized", "UnauthorizedProblem"),
    });
    expect(Object.keys(op.responses as object)).toEqual(["200", "401", "500"]);
  });

  it("lists no security for an endpoint that requires no caller", () => {
    const doc = document([identifiedOf(listUsers, "src/a.ts")], secured);
    expect(operationOf(doc, "/users", "get")).not.toHaveProperty("security");
  });

  it("lets a declared class take the place of the implicit forbidden", () => {
    const doc = document(
      [
        identifiedOf(
          listUsers.withScopes("x").withExceptions(ForbiddenException),
          "src/a.ts",
        ),
      ],
      secured,
    );
    expect(
      Object.keys(operationOf(doc, "/users", "get").responses as object),
    ).toEqual(["200", "401", "403", "500"]);
  });

  it("copies the tags", () => {
    const doc = document([
      identifiedOf(listUsers.withTags("users").withTags("public"), "src/a.ts"),
    ]);
    expect(operationOf(doc, "/users", "get").tags).toEqual(["users", "public"]);
  });

  it("lists the scopes under the security scheme of the config", () => {
    const doc = document(
      [
        identifiedOf(
          listUsers.withScopes("users:read", "users:list"),
          "src/a.ts",
        ),
      ],
      secured,
    );
    expect(operationOf(doc, "/users", "get").security).toEqual([
      { bearer: ["users:read", "users:list"] },
    ]);
  });

  it("omits security when the endpoint has no scopes", () => {
    const doc = document([identifiedOf(listUsers, "src/a.ts")], secured);
    expect(operationOf(doc, "/users", "get")).not.toHaveProperty("security");
  });

  it("omits security when the config sets no scheme", () => {
    const doc = document([identifiedOf(listUsers.withScopes("x"), "src/a.ts")]);
    expect(operationOf(doc, "/users", "get")).not.toHaveProperty("security");
  });

  it("merges the spec over the operation", () => {
    const doc = document([
      identifiedOf(
        listUsers.withTags("users").withSpec({
          summary: "List users",
          deprecated: true,
          operationId: "ignored",
          tags: ["replaced"],
          responses: { 200: { description: "A page of users" } },
        }),
        "src/a.ts",
      ),
    ]);
    const op = operationOf(doc, "/users", "get");
    expect(op.summary).toBe("List users");
    expect(op.deprecated).toBe(true);
    expect(op.operationId).toBe("getUsers");
    expect(op.tags).toEqual(["replaced"]);
    const responses = op.responses as Record<string, Record<string, unknown>>;
    expect(responses[200]?.description).toBe("A page of users");
    expect(responses[200]).toHaveProperty("content");
  });

  it("merges the openapi of the config last", () => {
    const doc = document([identifiedOf(listUsers, "src/a.ts")], {
      source: "./src",
      openapi: {
        info: { title: "Overridden", description: "Added" },
        servers: [{ url: "/api" }],
        tags: [{ name: "users" }],
        components: { schemas: { Empty: { type: "object" } } },
        paths: { "/users": { get: { summary: "From the config" } } },
      },
    });
    expect(doc.info).toEqual({
      title: "Overridden",
      version: "1.2.3",
      description: "Added",
    });
    expect(doc.servers).toEqual([{ url: "/api" }]);
    expect(doc.tags).toEqual([{ name: "users" }]);
    expect(doc.components).toEqual({
      schemas: {
        Empty: { type: "object" },
        InternalErrorProblem: expect.any(Object),
      },
    });
    const op = operationOf(doc, "/users", "get");
    expect(op.summary).toBe("From the config");
    expect(op.operationId).toBe("getUsers");
  });

  it("strips $schema from every schema", () => {
    const doc = document([
      identifiedOf(
        apiary
          .POST(
            "/users/{id}",
            {
              path: z.object({ id: z.string() }),
              query: z.object({ q: z.string() }),
              headers: z.object({ h: z.string() }),
              body: User,
            },
            User,
          )
          .withExceptions(UserNotFound)
          .handle(() => ({ id: "", name: "" })),
        "src/a.ts",
      ),
    ]);
    expect(JSON.stringify(doc)).not.toContain("$schema");
  });

  it("lifts a named validator into the components, and refers to it", () => {
    const Address = z.object({ city: z.string() }).meta({ id: "LiftAddress" });
    const Account = z
      .object({ id: z.string(), address: Address })
      .meta({ id: "LiftAccount", description: "An account" });
    const doc = document([
      identifiedOf(
        apiary.GET("/accounts", {}, z.array(Account)).handle(() => []),
        "src/a.ts",
      ),
      identifiedOf(
        apiary
          .GET(
            "/accounts/{id}",
            { path: z.object({ id: z.string() }) },
            Account,
          )
          .handle(() => ({ id: "", address: { city: "" } })),
        "src/b.ts",
      ),
    ]);
    const ref = { $ref: "#/components/schemas/LiftAccount" };
    const schemaAt = (route: string): unknown =>
      (
        operationOf(doc, route, "get").responses as Record<
          string,
          { content: Record<string, { schema: unknown }> }
        >
      )[200]!.content["application/json"]!.schema;
    expect(schemaAt("/accounts")).toEqual({ type: "array", items: ref });
    expect(schemaAt("/accounts/{id}")).toEqual(ref);
    expect(schemasOf(doc).LiftAccount).toEqual({
      type: "object",
      description: "An account",
      properties: {
        id: { type: "string" },
        address: { $ref: "#/components/schemas/LiftAddress" },
      },
      required: ["id", "address"],
      additionalProperties: false,
    });
    expect(schemasOf(doc).LiftAddress).toMatchObject({ type: "object" });
    expect(Object.keys(schemasOf(doc))).toEqual([
      "InternalErrorProblem",
      "InvalidInputProblem",
      "LiftAccount",
      "LiftAddress",
    ]);
    expect(JSON.stringify(doc)).not.toContain("$defs");
  });

  it("shares one model between a request and a response that read it alike", () => {
    const Tag = z.string().meta({ id: "SameTag" });
    const doc = document([
      identifiedOf(
        apiary.POST("/tags", { body: Tag }, Tag).handle(() => ""),
        "src/a.ts",
      ),
    ]);
    const op = operationOf(doc, "/tags", "post") as {
      requestBody: { content: Record<string, { schema: unknown }> };
    };
    expect(op.requestBody.content["application/json"]!.schema).toEqual({
      $ref: "#/components/schemas/SameTag",
    });
    expect(schemasOf(doc).SameTag).toEqual({ type: "string" });
    expect(schemasOf(doc)).not.toHaveProperty("SameTagInput");
  });

  it("names the request form of a model that a request reads differently", () => {
    const Inner = z
      .object({ n: z.number().default(1) })
      .meta({ id: "SplitInner" });
    const Outer = z.object({ inner: Inner }).meta({ id: "SplitOuter" });
    const doc = document([
      identifiedOf(
        apiary
          .POST("/outer", { body: Outer }, Outer)
          .handle(() => ({ inner: { n: 1 } })),
        "src/a.ts",
      ),
    ]);
    const op = operationOf(doc, "/outer", "post") as {
      requestBody: { content: Record<string, { schema: unknown }> };
      responses: Record<
        string,
        { content: Record<string, { schema: unknown }> }
      >;
    };
    expect(op.requestBody.content["application/json"]!.schema).toEqual({
      $ref: "#/components/schemas/SplitOuterInput",
    });
    expect(op.responses[201]!.content["application/json"]!.schema).toEqual({
      $ref: "#/components/schemas/SplitOuter",
    });
    const schemas = schemasOf(doc);
    expect(schemas.SplitInner!.required).toEqual(["n"]);
    expect(schemas.SplitInnerInput).not.toHaveProperty("required");
    expect(schemas.SplitOuterInput!.properties).toEqual({
      inner: { $ref: "#/components/schemas/SplitInnerInput" },
    });
    expect(schemas.SplitOuter!.properties).toEqual({
      inner: { $ref: "#/components/schemas/SplitInner" },
    });
  });

  it("lists the members of a named object of parameters, and makes no model of it", () => {
    const Cursor = z.string().meta({ id: "ParamCursor" });
    const Query = z.object({ after: Cursor }).meta({ id: "ParamQuery" });
    const doc = document([
      identifiedOf(
        apiary.GET("/items", { query: Query }, z.array(User)).handle(() => []),
        "src/a.ts",
      ),
    ]);
    expect(operationOf(doc, "/items", "get").parameters).toEqual([
      {
        name: "after",
        in: "query",
        required: true,
        schema: { $ref: "#/components/schemas/ParamCursor" },
      },
    ]);
    expect(schemasOf(doc)).toHaveProperty("ParamCursor");
    expect(schemasOf(doc)).not.toHaveProperty("ParamQuery");
  });

  it("moves the description and the deprecation of a parameter out of its schema", () => {
    const Cursor = z
      .string()
      .meta({ id: "DescribedCursor", description: "Where a page starts" });
    const doc = document([
      identifiedOf(
        apiary
          .GET(
            "/items/{id}",
            {
              path: z.object({ id: z.string().describe("The id of the item") }),
              query: z.object({
                limit: z
                  .number()
                  .meta({ description: "Max rows", examples: [10] }),
                old: z.string().optional().meta({ deprecated: true }),
                after: Cursor.optional(),
                before: Cursor.optional().describe("Where a page ends"),
                plain: z.string().optional(),
              }),
            },
            z.array(User),
          )
          .handle(() => []),
        "src/a.ts",
      ),
    ]);
    const cursor = { $ref: "#/components/schemas/DescribedCursor" };
    expect(operationOf(doc, "/items/{id}", "get").parameters).toEqual([
      {
        name: "id",
        in: "path",
        required: true,
        description: "The id of the item",
        schema: { type: "string" },
      },
      {
        name: "limit",
        in: "query",
        required: true,
        description: "Max rows",
        schema: { type: "number", examples: [10] },
      },
      {
        name: "old",
        in: "query",
        required: false,
        deprecated: true,
        schema: { type: "string" },
      },
      {
        name: "after",
        in: "query",
        required: false,
        description: "Where a page starts",
        schema: cursor,
      },
      {
        name: "before",
        in: "query",
        required: false,
        description: "Where a page ends",
        schema: cursor,
      },
      {
        name: "plain",
        in: "query",
        required: false,
        schema: { type: "string" },
      },
    ]);
    expect(schemasOf(doc).DescribedCursor).toEqual({
      type: "string",
      description: "Where a page starts",
    });
  });

  it("refers to a named validator that refers to itself", () => {
    const Tree: z.ZodType = z
      .object({
        get kids() {
          return z.array(Tree);
        },
      })
      .meta({ id: "SelfTree" });
    const doc = document([
      identifiedOf(
        apiary.GET("/tree", {}, Tree).handle(() => ({ kids: [] })),
        "src/a.ts",
      ),
    ]);
    expect(schemasOf(doc).SelfTree!.properties).toEqual({
      kids: {
        type: "array",
        items: { $ref: "#/components/schemas/SelfTree" },
      },
    });
  });

  it("rejects a validator that refers to itself and has no name", () => {
    const Node: z.ZodType = z.object({
      get kids() {
        return z.array(Node);
      },
    });
    for (const output of [Node, z.object({ root: Node })]) {
      const error = thrown(
        () =>
          document([
            identifiedOf(
              apiary.GET("/node", {}, output).handle(() => ({}) as never),
              "src/a.ts",
            ),
          ]),
        InvalidSourceError,
      );
      expect(error.issues[0]).toContain(
        "src/a.ts: a validator that refers to itself needs a name",
      );
    }
  });

  it("rejects two validators that share an id and differ", () => {
    const one = z.object({ a: z.string() }).meta({ id: "TwiceNamed" });
    const two = z.object({ b: z.string() }).meta({ id: "TwiceNamed" });
    const error = thrown(
      () =>
        document([
          identifiedOf(
            apiary.GET("/one", {}, one).handle(() => ({ a: "" })),
            "src/a.ts",
          ),
          identifiedOf(
            apiary.GET("/two", {}, two).handle(() => ({ b: "" })),
            "src/b.ts",
          ),
        ]),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      expect.stringContaining(
        'src/b.ts: two validators have the id "TwiceNamed"',
      ),
    ]);
  });

  it("rejects a model with the name of the component of an exception", () => {
    const Clash = z.string().meta({ id: "InternalErrorProblem" });
    const error = thrown(
      () =>
        document([
          identifiedOf(
            apiary.GET("/clash", {}, Clash).handle(() => ""),
            "src/a.ts",
          ),
        ]),
      InvalidSourceError,
    );
    expect(error.issues[0]).toContain(
      'the model "InternalErrorProblem" has the name of the component of an exception',
    );
  });

  it("rejects an output validator with no JSON Schema form", () => {
    const endpoints = [
      identifiedOf(
        apiary
          .GET(
            "/custom",
            {},
            z.custom<string>(() => true),
          )
          .handle(() => ""),
        "src/custom.ts",
      ),
    ];
    expect(() => document(endpoints)).toThrow(InvalidSourceError);
    const error = thrown(() => document(endpoints), InvalidSourceError);
    expect(error.issues).toHaveLength(1);
    expect(error.issues[0]).toMatch(/^src\/custom\.ts: /);
    expect(error.issues[0]).toContain("cannot be represented in JSON Schema");
  });

  it("rejects an output validator with a transform", () => {
    const error = thrown(
      () =>
        document([
          identifiedOf(
            apiary
              .GET(
                "/count",
                {},
                z.string().transform((s) => s.length),
              )
              .handle(() => "abc"),
            "src/count.ts",
          ),
        ]),
      InvalidSourceError,
    );
    expect(error.issues).toEqual([
      "src/count.ts: Transforms cannot be represented in JSON Schema",
    ]);
  });

  it("accepts a transform on an input validator", () => {
    const doc = document([
      identifiedOf(
        apiary
          .GET(
            "/users",
            { query: z.object({ n: z.string().transform((s) => s.length) }) },
            z.array(User),
          )
          .handle(() => []),
        "src/a.ts",
      ),
    ]);
    expect(operationOf(doc, "/users", "get").parameters).toEqual([
      { name: "n", in: "query", required: true, schema: { type: "string" } },
    ]);
  });

  it("reports every endpoint that fails, and keeps the ones that pass", () => {
    const error = thrown(
      () =>
        document([
          identifiedOf(
            apiary.GET("/a", {}, z.date()).handle(() => new Date()),
            "src/a.ts",
          ),
          identifiedOf(listUsers, "src/b.ts"),
          identifiedOf(
            apiary
              .GET(
                "/c",
                {},
                z.custom(() => true),
              )
              .handle(() => 1),
            "src/c.ts",
          ),
        ]),
      InvalidSourceError,
    );
    expect(error.issues.map((issue) => issue.split(":")[0])).toEqual([
      "src/a.ts",
      "src/c.ts",
    ]);
  });
});

describe("componentOf", () => {
  it("names the component of a code in Pascal case", () => {
    expect(componentOf("user_not_found")).toBe("UserNotFoundProblem");
    expect(componentOf("conflict")).toBe("ConflictProblem");
    expect(componentOf("rate-limit.exceeded")).toBe("RateLimitExceededProblem");
  });
});

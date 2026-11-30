import { page } from "@open-apiary/h3";
import { mockApiary } from "@open-apiary/testing";
import { apiary, makeApiary as coreMakeApiary } from "open-apiary";
import { createApp, createRouter, defineEventHandler, toWebHandler } from "h3";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import document from "./fixtures/openapi";

import docs from "../src/runtime/docs";
import { makeApiary } from "../src/runtime/engine";
import missing from "../src/runtime/missing";
import openapi from "../src/runtime/openapi";
import { defineApiaryRoute } from "../src/runtime/route";

/** An endpoint with a scope, as a route module of a package would export it. */
const getUser = apiary
  .GET(
    "/users/{id}",
    { path: z.object({ id: z.string() }) },
    z.object({ id: z.string(), by: z.string() }),
  )
  .withScopes("users:read")
  .handle((ctx, input) => ({
    id: input.path.id,
    by: String(ctx.caller.subject ?? ""),
  }));

/**
 * The server, as Nitro would assemble it from what the module registers: a
 * middleware that reads the caller from the request, the document, the page,
 * one handler for the endpoint, and the catch-all under `/api`. The tests
 * send `Request` objects through the web handler.
 */
const app = createApp();
app.use(
  defineEventHandler((event) => {
    const scopes = event.headers.get("x-scopes");
    if (scopes !== null) {
      event.context.apiary = {
        caller: { scopes: scopes.split(","), subject: "ada" },
      };
    }
  }),
);
app.use(
  createRouter()
    .get("/api/openapi.json", openapi)
    .get("/api/docs", docs)
    .get(
      "/api/users/:id",
      defineApiaryRoute(mockApiary({ getUsersById: getUser }), "getUsersById"),
    )
    .use("/api/**", missing),
);

const handle = toWebHandler(app);

/** Sends a request to the server. */
const send = (
  path: string,
  init: RequestInit & { headers?: Record<string, string> } = {},
): Promise<Response> => handle(new Request(`http://localhost${path}`, init));

describe("the document handler", () => {
  it("serves the document of the package", async () => {
    const res = await send("/api/openapi.json");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.json()).toEqual(document);
  });
});

describe("the docs handler", () => {
  it("serves the Scalar page over the document under the base", async () => {
    const res = await send("/api/docs");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await res.text()).toBe(page("/api/openapi.json"));
  });
});

describe("the service", () => {
  it("is made by the factory of the core", () => {
    expect(makeApiary).toBe(coreMakeApiary);
  });
});

describe("a route handler", () => {
  it("is the route handler of the h3 integration", async () => {
    const h3 = await import("@open-apiary/h3");
    expect(defineApiaryRoute).toBe(h3.defineApiaryRoute);
  });

  it("invokes its endpoint with the path parameter and the caller of the middleware", async () => {
    const res = await send("/api/users/42", {
      headers: { "x-scopes": "users:read" },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: "42", by: "ada" });
  });

  it("answers 401 for a request that no middleware describes", async () => {
    const res = await send("/api/users/42");
    expect(res.status).toBe(401);
    expect(res.headers.get("content-type")).toBe("application/problem+json");
    expect(await res.json()).toMatchObject({
      status: 401,
      code: "unauthorized",
    });
  });

  it("answers 403 for a caller without the scopes", async () => {
    const res = await send("/api/users/42", {
      headers: { "x-scopes": "users:write" },
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({
      status: 403,
      code: "forbidden",
      scopes: ["users:read"],
    });
  });
});

describe("the catch-all", () => {
  it("answers 404 for a path that no endpoint has", async () => {
    const res = await send("/api/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({
      statusCode: 404,
      statusMessage: "Not Found",
    });
  });

  it("answers 404 for a method that the route does not have", async () => {
    const res = await send("/api/users/42", { method: "DELETE" });
    expect(res.status).toBe(404);
  });

  it("leaves the endpoint and the documents alone", async () => {
    expect((await send("/api/openapi.json")).status).toBe(200);
    expect((await send("/api/docs")).status).toBe(200);
  });
});

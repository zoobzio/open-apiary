import { mockApiary, mockBundle } from "@open-apiary/testing";
import { apiary, ConflictException, NotFoundException } from "open-apiary";
import { z } from "zod";

/** The id of the one user that `getUsersById` finds. */
export const FOUND = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

/** The id that `getUsersById` answers with a 404. */
export const MISSING = "00000000-0000-0000-0000-000000000000";

/** The OpenAPI document that the tests serve. */
export const DOCUMENT = {
  openapi: "3.1.0",
  info: { title: "Fixture", version: "0.0.0" },
  paths: {},
};

const User = z.object({ id: z.string(), name: z.string() });

/** The endpoints of the tests, by operation id. */
export const endpoints = {
  getHealth: apiary
    .GET("/health", {}, z.object({ ok: z.literal(true) }))
    .handle(() => ({ ok: true })),
  getUsersById: apiary
    .GET("/users/{id}", { path: z.object({ id: z.uuid() }) }, User)
    .handle((_ctx, input) => {
      if (input.path.id === MISSING) {
        throw new NotFoundException("no such user");
      }
      return { id: input.path.id, name: "Ada" };
    })
    .withExceptions(NotFoundException)
    .withScopes("users:read"),
  getUsersMe: apiary
    .GET("/users/me", {}, User)
    .withAuth()
    .handle((ctx) => ({ id: "me", name: String(ctx.caller.subject ?? "") })),
  getTagsByName: apiary
    .GET(
      "/tags/{name}",
      { path: z.object({ name: z.string() }) },
      z.object({ name: z.string() }),
    )
    .handle((_ctx, input) => ({ name: input.path.name })),
  getSearch: apiary
    .GET(
      "/search",
      {
        query: z.object({
          limit: z.coerce.number().int().max(100).default(10),
        }),
        headers: z.object({ "x-trace": z.string().optional() }),
      },
      z.object({ limit: z.number(), trace: z.string() }),
    )
    .handle((_ctx, input) => ({
      limit: input.query.limit,
      trace: input.headers["x-trace"] ?? "",
    })),
  postUsers: apiary
    .POST("/users", { body: z.object({ name: z.string().min(1) }) }, User)
    .handle((_ctx, input) => ({ id: FOUND, name: input.body.name })),
  deleteUsersById: apiary
    .DELETE("/users/{id}", { path: z.object({ id: z.uuid() }) }, z.void())
    .handle(() => undefined)
    .withStatus(204),
  getBroken: apiary.GET("/broken", {}, User).handle(() => {
    throw new Error("boom");
  }),
  getUndeclared: apiary.GET("/undeclared", {}, User).handle(() => {
    throw new ConflictException("taken");
  }),
};

/** The bundle of the tests, in the shape that `apiary build` writes. */
export const bundle = mockBundle(endpoints);

/** The service of the tests, with the document. */
export default mockApiary(endpoints, { document: DOCUMENT });
